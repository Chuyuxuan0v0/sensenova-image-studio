'use strict';
// lib/providers.js — 生图协议适配层
//
// 浏览器不能直接调 OpenAI（无 CORS），中转站地址又千奇百怪，
// 所以生成请求统一由本地服务发出：前端只描述「用哪个协议、哪个模型、
// 什么参数」，这里负责把它翻译成各家上游真正要的请求体，再把响应
// 解析回统一的 { images: [{ buffer, mimeType }], text, usage }。
//
// 支持的协议（protocol）：
//   sensenova              商汤 SenseNova  /images/generations + /images/edits（JSON）
//   openai-images          OpenAI 官方 Images API（generations JSON / edits JSON，multipart 兜底）
//   openai-chat            中转站把生图模型挂在 /chat/completions 上（New API 等）
//   gemini-interactions    Google 官方 Interactions API（当前主推）
//   gemini-generatecontent Google generateContent（官方仍支持，标记为 legacy；多数 Gemini 中转用这个）
//
// 所有协议输入统一为：
//   { baseUrl, apiKey, model, prompt, images: [{ buffer, mimeType }], params }
// 输出统一为：
//   { images: [{ buffer, mimeType, size? }], text, revisedPrompt, usage, upstream, size? }

const DEFAULT_TIMEOUT_MS = 10 * 60 * 1000; // 生图可能很慢，10 分钟上限
// 上游安全上限：单次请求最多取几张图。UI 侧另有产品上限
// （web/src/catalog.js 的 MAX_GENERATION_COUNT = 4），两者语义不同——
// 这里只保证不越过上游的硬限制，「一次点击最多出几张」由 UI 决定。
const MAX_IMAGES_PER_CALL = 10;
// 参考图默认上限，部分模型限制更严；超了直接报错，不静默丢弃
const MAX_REF_IMAGES = 14;
const MAX_ERROR_TEXT = 1200;

class ProviderError extends Error {
  constructor(message, extra = {}) {
    super(message);
    this.name = 'ProviderError';
    this.status = extra.status || 502;
    this.detail = extra.detail || '';
    this.upstream = extra.upstream || null;
  }
}

// ---------------------------------------------------------------- 工具

function clampInt(value, min, max, fallback) {
  const n = parseInt(value, 10);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

/** 只允许 http/https，避免 file:// 之类被当成上游地址 */
function normalizeBaseUrl(raw, fallback) {
  const candidate = String(raw || '').trim() || fallback;
  let url;
  try {
    url = new URL(candidate);
  } catch {
    throw new ProviderError(`Base URL 不是合法地址：${candidate}`, { status: 400 });
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new ProviderError(`Base URL 只支持 http/https，收到：${url.protocol}`, { status: 400 });
  }
  // 去掉结尾斜杠，方便拼接
  return url.toString().replace(/\/+$/, '');
}

function joinUrl(base, path) {
  return base.replace(/\/+$/, '') + (path.startsWith('/') ? path : '/' + path);
}

function dataUrlOf(image) {
  return `data:${image.mimeType || 'image/png'};base64,${image.buffer.toString('base64')}`;
}

function mimeToExt(mime) {
  const m = String(mime || '').toLowerCase();
  if (m.includes('jpeg') || m.includes('jpg')) return 'jpg';
  if (m.includes('webp')) return 'webp';
  if (m.includes('gif')) return 'gif';
  return 'png';
}

async function fetchWithTimeout(url, init, timeoutMs) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs || DEFAULT_TIMEOUT_MS);
  try {
    return await fetch(url, { ...init, signal: ctrl.signal });
  } catch (err) {
    if (err && err.name === 'AbortError') {
      throw new ProviderError(`上游超时（${Math.round((timeoutMs || DEFAULT_TIMEOUT_MS) / 1000)}s 未返回）`, {
        status: 504,
        upstream: { url },
      });
    }
    throw new ProviderError(`无法连接上游：${err?.message || err}`, { status: 502, upstream: { url } });
  } finally {
    clearTimeout(timer);
  }
}

async function readBody(res) {
  const text = await res.text();
  if (!text) return { text: '', json: null };
  try {
    return { text, json: JSON.parse(text) };
  } catch {
    return { text, json: null };
  }
}

/** 把各家五花八门的错误体压成一句人能读懂的话 */
function errorMessageFrom(json, text, status) {
  const pick = (v) => (typeof v === 'string' && v.trim() ? v.trim() : null);
  const candidates = [
    pick(json?.error?.message),
    pick(json?.error?.msg),
    pick(typeof json?.error === 'string' ? json.error : null),
    pick(json?.message),
    pick(json?.detail),
    pick(json?.error?.code),
    pick(json?.promptFeedback?.blockReason),
  ].filter(Boolean);
  if (candidates.length) return candidates.join('：').slice(0, MAX_ERROR_TEXT);
  const raw = (text || '').trim();
  if (raw) return raw.slice(0, MAX_ERROR_TEXT);
  return `上游返回 HTTP ${status}`;
}

async function requestJson(url, { headers = {}, body, method = 'POST', timeoutMs, upstreamLabel }) {
  const res = await fetchWithTimeout(
    url,
    {
      method,
      headers: { 'Content-Type': 'application/json', ...headers },
      body: body === undefined ? undefined : JSON.stringify(body),
    },
    timeoutMs,
  );
  const { text, json } = await readBody(res);
  if (!res.ok) {
    throw new ProviderError(errorMessageFrom(json, text, res.status), {
      status: res.status >= 400 && res.status < 600 ? res.status : 502,
      detail: text.slice(0, MAX_ERROR_TEXT),
      upstream: { url: upstreamLabel || url, status: res.status },
    });
  }
  if (!json) {
    throw new ProviderError('上游返回的不是 JSON', {
      status: 502,
      detail: text.slice(0, MAX_ERROR_TEXT),
      upstream: { url: upstreamLabel || url, status: res.status },
    });
  }
  return json;
}

async function requestMultipart(url, { headers = {}, fields = {}, files = [], timeoutMs }) {
  const form = new FormData();
  for (const [k, v] of Object.entries(fields)) {
    if (v === undefined || v === null || v === '') continue;
    form.append(k, String(v));
  }
  for (const f of files) {
    const blob = new Blob([f.buffer], { type: f.mimeType || 'image/png' });
    form.append(f.field, blob, f.filename || `image.${mimeToExt(f.mimeType)}`);
  }
  const res = await fetchWithTimeout(url, { method: 'POST', headers, body: form }, timeoutMs);
  const { text, json } = await readBody(res);
  if (!res.ok) {
    throw new ProviderError(errorMessageFrom(json, text, res.status), {
      status: res.status >= 400 && res.status < 600 ? res.status : 502,
      detail: text.slice(0, MAX_ERROR_TEXT),
      upstream: { url, status: res.status },
    });
  }
  if (!json) {
    throw new ProviderError('上游返回的不是 JSON', {
      status: 502,
      detail: text.slice(0, MAX_ERROR_TEXT),
      upstream: { url, status: res.status },
    });
  }
  return json;
}

/**
 * 用魔数判断真实图片类型。
 * SenseNova / OpenAI 的 b64 响应都不带 mime_type，CDN 的 content-type 也不一定准，
 * 而落盘扩展名与对外 Content-Type 都跟着 mimeType 走 —— 判错就会出现「选 JPEG 却存成 .png」。
 */
function sniffMime(buf) {
  if (!buf || buf.length < 12) return null;
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return 'image/png';
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
  if (buf.subarray(0, 4).toString('latin1') === 'RIFF' && buf.subarray(8, 12).toString('latin1') === 'WEBP')
    return 'image/webp';
  if (buf.subarray(0, 3).toString('latin1') === 'GIF') return 'image/gif';
  return null;
}

/** 上游只给 URL 时由服务端下载落盘（顺便解决 CDN 链接过期与 CORS） */
async function downloadImage(url, timeoutMs) {
  const res = await fetchWithTimeout(url, { method: 'GET' }, timeoutMs || 120000);
  if (!res.ok) throw new ProviderError(`下载结果图失败：HTTP ${res.status}`, { status: 502, upstream: { url } });
  const buf = Buffer.from(await res.arrayBuffer());
  const declared = (res.headers.get('content-type') || '').split(';')[0].trim();
  return { buffer: buf, mimeType: sniffMime(buf) || declared || 'image/png' };
}

function bufferFromMaybeDataUrl(value) {
  const s = String(value || '');
  const m = /^data:([^;,]+)?(;base64)?,(.*)$/s.exec(s);
  if (!m) return null;
  const mime = m[1] || 'image/png';
  const data = m[2] ? m[3] : Buffer.from(decodeURIComponent(m[3]), 'utf8').toString('base64');
  const buffer = Buffer.from(data, 'base64');
  return { buffer, mimeType: sniffMime(buffer) || mime };
}

async function imagesFromDataList(list, timeoutMs, fallbackSize) {
  const out = [];
  for (const item of list || []) {
    if (!item) continue;
    let image;
    if (item.b64_json) {
      const buffer = Buffer.from(item.b64_json, 'base64');
      image = { buffer, mimeType: sniffMime(buffer) || item.mime_type || item.mimeType || 'image/png' };
    } else if (item.url) {
      const inline = bufferFromMaybeDataUrl(item.url);
      image = inline || (await downloadImage(item.url, timeoutMs));
    } else continue;
    const size = item.size || fallbackSize;
    if (typeof size === 'string' && size) image.size = size;
    out.push(image);
  }
  return out;
}

function noImageError(protocol, json, upstream) {
  const hint = {
    'openai-chat': '中转站可能没有按图片格式返回，检查该模型是否支持 chat 生图',
    'gemini-generatecontent': '模型没有返回图片，检查是否需要 responseModalities 或模型 ID 是否正确',
    'gemini-interactions': '模型没有返回图片，检查模型 ID 与 Api-Revision 是否匹配',
  }[protocol];
  return new ProviderError(hint ? `响应里没有图片：${hint}` : '响应里没有图片', {
    status: 502,
    detail: JSON.stringify(json).slice(0, MAX_ERROR_TEXT),
    upstream,
  });
}

function countOf(params) {
  return clampInt(params?.n, 1, MAX_IMAGES_PER_CALL, 1);
}

/** 不支持 n 的协议：并发发 n 次单张请求 */
async function fanOut(fn, n) {
  if (n <= 1) return [await fn(1)];
  const results = await Promise.all(Array.from({ length: n }, (_, i) => fn(i + 1)));
  return results;
}

function mergeFanOut(results) {
  const images = [];
  let text = '';
  let usage = null;
  let upstream = null;
  for (const r of results) {
    images.push(...r.images);
    if (r.text) text += (text ? '\n' : '') + r.text;
    if (r.usage) usage = r.usage;
    if (r.upstream) upstream = r.upstream;
  }
  return { images, text, revisedPrompt: '', usage, upstream };
}

// ---------------------------------------------------------------- SenseNova

const SENSENOVA_UPSTREAM = 'https://token.sensenova.cn/v1';
const SENSENOVA_U16 = 'sensenova-u1.6-lite';
const LEGACY_PROXY_PORT = 9119;
let selfPort = Number(process.env.PORT) || LEGACY_PROXY_PORT;

/** serve.js 启动时告诉适配层自己的端口，用于识别旧版「自家代理」地址 */
function setSelfPort(port) {
  const n = Number(port);
  if (Number.isFinite(n) && n > 0) selfPort = n;
}

function sensenovaBase(raw) {
  const base = normalizeBaseUrl(raw, SENSENOVA_UPSTREAM);
  // 旧版本把 Base URL 填成自家代理（http://localhost:9119/v1），
  // 现在生成已由本服务统一发出，不能再绕回自己。
  // 只认「本机 + 本服务端口 + /v1」，其它本机端口的中转照常使用。
  const u = new URL(base);
  const isSelf = ['localhost', '127.0.0.1', '::1', '[::1]'].includes(u.hostname);
  const port = u.port || (u.protocol === 'https:' ? '443' : '80');
  if (isSelf && String(port) === String(selfPort) && /^\/v1\/?$/.test(u.pathname)) {
    return SENSENOVA_UPSTREAM;
  }
  return base;
}

function maxRefImages(protocol, model) {
  return String(protocol).trim() === 'sensenova' && String(model).trim() === SENSENOVA_U16 ? 5 : MAX_REF_IMAGES;
}

function validateSenseNovaU16(p) {
  if (p.n !== undefined && p.n !== 1) {
    throw new ProviderError('U1.6 Lite 每次只能生成 1 张图片（n 必须为 1）', { status: 400 });
  }
  if (p.size !== undefined && p.size !== 'auto') {
    const match = typeof p.size === 'string' && /^([1-9]\d{2,3})x([1-9]\d{2,3})$/.exec(p.size);
    const width = Number(match?.[1]);
    const height = Number(match?.[2]);
    const validSide = (v) => v >= 512 && v <= 4096 && v % 32 === 0;
    if (!validSide(width) || !validSide(height) || width > 3 * height || height > 3 * width) {
      throw new ProviderError('size 应为 auto 或 宽x高，宽高须为 512 到 4096 之间的 32 倍数，长边不能超过短边的 3 倍', {
        status: 400,
      });
    }
  }
  if (p.output_format !== undefined && !['png', 'jpeg', 'webp'].includes(p.output_format)) {
    throw new ProviderError('output_format 只支持 png、jpeg 或 webp', { status: 400 });
  }
  if (p.response_format !== undefined && !['b64_json', 'url'].includes(p.response_format)) {
    throw new ProviderError('response_format 只支持 b64_json 或 url', { status: 400 });
  }
  for (const key of ['watermark', 'prompt_extend', 'self_correction']) {
    if (p[key] !== undefined && typeof p[key] !== 'boolean') {
      throw new ProviderError(`${key} 必须为布尔值`, { status: 400 });
    }
  }
}

async function sensenova(ctx) {
  const base = sensenovaBase(ctx.baseUrl);
  const p = ctx.params || {};
  const isU16 = ctx.model === SENSENOVA_U16;
  if (isU16) validateSenseNovaU16(p);
  const n = countOf(p);
  const isEdit = ctx.images.length > 0;
  const url = joinUrl(base, isEdit ? '/images/edits' : '/images/generations');
  const size = p.size || 'auto';
  const responseFormat = p.response_format || 'b64_json';
  const common = {
    model: ctx.model,
    prompt: ctx.prompt,
    n,
    size,
    response_format: responseFormat,
    // 实测 /images/edits 同样接受 output_format（返回真正的 JPEG），所以两条路都带上
    output_format: p.output_format || 'png',
    watermark: p.watermark !== false,
    prompt_extend: p.prompt_extend !== false,
  };
  if (isU16) common.self_correction = p.self_correction !== false;
  const body = isEdit ? { ...common, images: ctx.images.map((img) => ({ image_url: dataUrlOf(img) })) } : common;

  const json = await requestJson(url, {
    headers: { Authorization: `Bearer ${ctx.apiKey}` },
    body,
    timeoutMs: ctx.timeoutMs,
  });
  const images = await imagesFromDataList(json?.data, ctx.timeoutMs, json.size);
  if (!images.length) throw noImageError('sensenova', json, { url });
  return {
    images,
    ...(images[0].size && { size: images[0].size }),
    text: '',
    revisedPrompt: json?.data?.[0]?.revised_prompt || '',
    usage: json?.usage || null,
    upstream: { url },
  };
}

// ---------------------------------------------------------------- OpenAI Images

function openAiImageFields(p) {
  const fields = {};
  if (p.size) fields.size = p.size;
  if (p.quality && p.quality !== 'auto') fields.quality = p.quality;
  if (p.output_format) fields.output_format = p.output_format;
  if (p.background && p.background !== 'auto') fields.background = p.background;
  if (p.moderation && p.moderation !== 'auto') fields.moderation = p.moderation;
  if (p.output_compression != null && ['jpeg', 'webp'].includes(p.output_format)) {
    fields.output_compression = clampInt(p.output_compression, 0, 100, 100);
  }
  if (p.input_fidelity && p.input_fidelity !== 'auto') fields.input_fidelity = p.input_fidelity;
  return fields;
}

async function openaiImages(ctx) {
  const base = normalizeBaseUrl(ctx.baseUrl, 'https://api.openai.com/v1');
  const p = ctx.params || {};
  const n = countOf(p);
  const headers = { Authorization: `Bearer ${ctx.apiKey}` };
  const fields = openAiImageFields(p);
  const isEdit = ctx.images.length > 0;
  const url = joinUrl(base, isEdit ? '/images/edits' : '/images/generations');

  let json;
  if (!isEdit) {
    json = await requestJson(url, {
      headers,
      body: { model: ctx.model, prompt: ctx.prompt, n, ...fields },
      timeoutMs: ctx.timeoutMs,
    });
  } else {
    // 官方文档现在把 /images/edits 写成 JSON（images[].image_url），
    // 但 SDK 与多数中转仍走 multipart。先按 JSON 发，4xx 再用 multipart 兜底。
    try {
      json = await requestJson(url, {
        headers,
        body: {
          model: ctx.model,
          prompt: ctx.prompt,
          n,
          ...fields,
          images: ctx.images.map((img) => ({ image_url: dataUrlOf(img) })),
        },
        timeoutMs: ctx.timeoutMs,
      });
    } catch (err) {
      const retryable = err instanceof ProviderError && [400, 415, 422].includes(err.status);
      if (!retryable) throw err;
      json = await requestMultipart(url, {
        headers,
        fields: { model: ctx.model, prompt: ctx.prompt, n, ...fields },
        files: ctx.images.map((img) => ({
          field: 'image[]',
          buffer: img.buffer,
          mimeType: img.mimeType,
          filename: `image.${mimeToExt(img.mimeType)}`,
        })),
        timeoutMs: ctx.timeoutMs,
      });
    }
  }

  const images = await imagesFromDataList(json?.data, ctx.timeoutMs);
  if (!images.length) throw noImageError('openai-images', json, { url });
  return {
    images,
    text: '',
    revisedPrompt: json?.data?.[0]?.revised_prompt || '',
    usage: json?.usage || null,
    upstream: { url },
  };
}

// ---------------------------------------------------------------- OpenAI 兼容 chat（中转站）

function collectImagesFromChat(json) {
  const found = [];
  const push = (value) => {
    const inline = bufferFromMaybeDataUrl(value);
    if (inline) found.push(inline);
  };
  const msg = json?.choices?.[0]?.message;
  if (msg) {
    for (const item of msg.images || []) {
      push(item?.image_url?.url || item?.url || item?.b64_json);
    }
    if (Array.isArray(msg.content)) {
      for (const part of msg.content) {
        push(part?.image_url?.url || part?.image?.url || part?.image?.b64_json || part?.b64_json);
      }
    } else if (typeof msg.content === 'string') {
      const re = /data:image\/[a-zA-Z0-9.+-]+;base64,[A-Za-z0-9+/=]+/g;
      for (const m of msg.content.match(re) || []) push(m);
    }
  }
  // 有些中转直接返回 Images API 的形状
  for (const item of json?.data || []) push(item?.b64_json ? `data:image/png;base64,${item.b64_json}` : item?.url);
  // 也有中转原样透传 Gemini 的 candidates
  for (const cand of json?.candidates || []) {
    for (const part of cand?.content?.parts || []) {
      const inline = part?.inlineData || part?.inline_data;
      if (inline?.data)
        found.push({
          buffer: Buffer.from(inline.data, 'base64'),
          mimeType: inline.mimeType || inline.mime_type || 'image/png',
        });
    }
  }
  return found;
}

function chatText(json) {
  const msg = json?.choices?.[0]?.message;
  if (!msg) return '';
  if (typeof msg.content === 'string') {
    // 去掉内嵌的 base64，只留文字
    return msg.content.replace(/data:image\/[a-zA-Z0-9.+-]+;base64,[A-Za-z0-9+/=]+/g, '').trim();
  }
  if (Array.isArray(msg.content)) {
    return msg.content
      .filter((p) => p?.type === 'text' && p.text)
      .map((p) => p.text)
      .join('\n')
      .trim();
  }
  return '';
}

async function openaiChat(ctx) {
  const base = normalizeBaseUrl(ctx.baseUrl, '');
  if (!base) throw new ProviderError('该协议需要填写 Base URL', { status: 400 });
  const url = joinUrl(base, '/chat/completions');
  const n = countOf(ctx.params);
  const content = [
    { type: 'text', text: ctx.prompt },
    ...ctx.images.map((img) => ({ type: 'image_url', image_url: { url: dataUrlOf(img) } })),
  ];

  const results = await fanOut(async () => {
    const json = await requestJson(url, {
      headers: { Authorization: `Bearer ${ctx.apiKey}` },
      body: { model: ctx.model, messages: [{ role: 'user', content }], stream: false },
      timeoutMs: ctx.timeoutMs,
    });
    const images = collectImagesFromChat(json);
    if (!images.length) throw noImageError('openai-chat', json, { url });
    return { images, text: chatText(json), usage: json?.usage || null, upstream: { url } };
  }, n);

  return mergeFanOut(results);
}

// ---------------------------------------------------------------- Gemini

function geminiBase(raw, fallback = 'https://generativelanguage.googleapis.com') {
  let base = normalizeBaseUrl(raw, fallback);
  // 允许用户把 Base URL 写成 .../v1beta 或 .../v1，这里统一剥掉后缀
  base = base.replace(/\/v1(beta)?$/i, '');
  return base;
}

function geminiAspect(p) {
  return p?.aspect_ratio || p?.aspectRatio || '';
}

function geminiImageSize(p) {
  const v = p?.image_size || p?.imageSize || '';
  if (!v || v === 'auto') return '';
  return String(v).toUpperCase();
}

function geminiMime(p) {
  const fmt = p?.output_format;
  if (fmt === 'jpeg' || fmt === 'jpg') return 'image/jpeg';
  if (fmt === 'webp') return 'image/webp';
  return '';
}

function geminiErrorGuard(json, url) {
  if (json?.error) {
    throw new ProviderError(errorMessageFrom(json, '', 400), {
      status: 400,
      detail: JSON.stringify(json.error).slice(0, MAX_ERROR_TEXT),
      upstream: { url },
    });
  }
  if (json?.promptFeedback?.blockReason) {
    throw new ProviderError(`请求被安全策略拦截：${json.promptFeedback.blockReason}`, {
      status: 400,
      upstream: { url },
    });
  }
}

function geminiImagesFromSteps(steps) {
  const images = [];
  let text = '';
  for (const step of steps || []) {
    if (step?.type !== 'model_output') continue;
    for (const block of step.content || []) {
      if (block?.type === 'image' && block.data) {
        images.push({
          buffer: Buffer.from(block.data, 'base64'),
          mimeType: block.mime_type || block.mimeType || 'image/png',
        });
      } else if (block?.type === 'text' && block.text) {
        text += (text ? '\n' : '') + block.text;
      }
    }
  }
  return { images, text };
}

async function geminiInteractions(ctx) {
  const base = geminiBase(ctx.baseUrl);
  const url = joinUrl(base, '/v1beta/interactions');
  const p = ctx.params || {};
  const n = countOf(p);
  const input = [
    { type: 'text', text: ctx.prompt },
    ...ctx.images.map((img) => ({
      type: 'image',
      mime_type: img.mimeType || 'image/png',
      data: img.buffer.toString('base64'),
    })),
  ];
  const responseFormat = { type: 'image' };
  const ar = geminiAspect(p);
  const is = geminiImageSize(p);
  const mime = geminiMime(p);
  if (ar) responseFormat.aspect_ratio = ar;
  if (is) responseFormat.image_size = is;
  if (mime) responseFormat.mime_type = mime;

  const results = await fanOut(async () => {
    const body = { model: ctx.model, input, response_format: responseFormat, store: false };
    if (p.grounding) body.tools = [{ type: 'google_search' }];
    const json = await requestJson(url, {
      headers: { 'x-goog-api-key': ctx.apiKey, 'Api-Revision': '2026-05-20' },
      body,
      timeoutMs: ctx.timeoutMs,
    });
    geminiErrorGuard(json, url);
    let { images, text } = geminiImagesFromSteps(json?.steps);
    // SDK 便利字段（部分中转会直接给）
    if (!images.length && json?.output_image?.data) {
      images = [
        { buffer: Buffer.from(json.output_image.data, 'base64'), mimeType: json.output_image.mime_type || 'image/png' },
      ];
    }
    if (!images.length) throw noImageError('gemini-interactions', json, { url });
    return { images, text: text || json?.output_text || '', usage: json?.usage || null, upstream: { url } };
  }, n);

  return mergeFanOut(results);
}

async function geminiGenerateContent(ctx) {
  const base = geminiBase(ctx.baseUrl);
  const url = `${joinUrl(base, '/v1beta/models')}/${encodeURIComponent(ctx.model)}:generateContent`;
  const p = ctx.params || {};
  const n = countOf(p);
  const parts = [
    { text: ctx.prompt },
    ...ctx.images.map((img) => ({
      inlineData: { mimeType: img.mimeType || 'image/png', data: img.buffer.toString('base64') },
    })),
  ];
  const imageConfig = {};
  const ar = geminiAspect(p);
  const is = geminiImageSize(p);
  if (ar) imageConfig.aspectRatio = ar;
  if (is) imageConfig.imageSize = is;

  const results = await fanOut(async () => {
    const json = await requestJson(url, {
      // 官方用 x-goog-api-key；不少中转同时认 Bearer，两个都带上
      headers: { 'x-goog-api-key': ctx.apiKey, Authorization: `Bearer ${ctx.apiKey}` },
      body: {
        contents: [{ role: 'user', parts }],
        generationConfig: {
          responseModalities: ['TEXT', 'IMAGE'],
          ...(Object.keys(imageConfig).length ? { imageConfig } : {}),
        },
      },
      timeoutMs: ctx.timeoutMs,
    });
    geminiErrorGuard(json, url);

    const images = [];
    let text = '';
    for (const cand of json?.candidates || []) {
      for (const part of cand?.content?.parts || []) {
        const inline = part?.inlineData || part?.inline_data;
        if (inline?.data) {
          images.push({
            buffer: Buffer.from(inline.data, 'base64'),
            mimeType: inline.mimeType || inline.mime_type || 'image/png',
          });
        } else if (part?.text) {
          text += (text ? '\n' : '') + part.text;
        }
      }
    }
    if (!images.length) throw noImageError('gemini-generatecontent', json, { url });
    return { images, text, usage: json?.usageMetadata || null, upstream: { url } };
  }, n);

  return mergeFanOut(results);
}

// ---------------------------------------------------------------- 入口

const ADAPTERS = {
  sensenova,
  'openai-images': openaiImages,
  'openai-chat': openaiChat,
  'gemini-interactions': geminiInteractions,
  'gemini-generatecontent': geminiGenerateContent,
};

const PROTOCOLS = Object.keys(ADAPTERS);

/**
 * 统一生成入口。
 * @returns {Promise<{images: Array<{buffer: Buffer, mimeType: string, size?: string}>, size?: string, text: string, revisedPrompt: string, usage: any, upstream: any}>}
 */
async function generate(request) {
  const protocol = String(request?.protocol || '').trim();
  const adapter = ADAPTERS[protocol];
  if (!adapter) {
    throw new ProviderError(`不支持的协议：${protocol || '(空)'}，可选 ${PROTOCOLS.join(' / ')}`, { status: 400 });
  }
  if (!request.apiKey || !String(request.apiKey).trim()) {
    throw new ProviderError('缺少 API Key', { status: 400 });
  }
  if (!request.model || !String(request.model).trim()) {
    throw new ProviderError('缺少模型 ID', { status: 400 });
  }
  if (!request.prompt || !String(request.prompt).trim()) {
    throw new ProviderError('缺少 Prompt', { status: 400 });
  }
  const images = Array.isArray(request.images) ? request.images : [];
  const limit = maxRefImages(protocol, request.model);
  if (images.length > limit) {
    throw new ProviderError(`参考图最多 ${limit} 张，收到 ${images.length} 张`, { status: 400 });
  }

  return adapter({
    baseUrl: request.baseUrl,
    apiKey: String(request.apiKey).trim(),
    model: String(request.model).trim(),
    prompt: String(request.prompt).trim(),
    images,
    params: request.params || {},
    timeoutMs: clampInt(request.timeoutMs, 5000, 30 * 60 * 1000, DEFAULT_TIMEOUT_MS),
  });
}

module.exports = {
  generate,
  maxRefImages,
  setSelfPort,
  ProviderError,
  PROTOCOLS,
  // 导出给测试用
  _internal: { normalizeBaseUrl, sensenovaBase, geminiBase, mimeToExt, collectImagesFromChat, geminiImagesFromSteps },
};
