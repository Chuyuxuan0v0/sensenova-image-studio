// serve.js — 一体化本地服务
// ① 页面 (/)  ② 生成 API (/api/projects/<pid>/generate)  ③ 本地归档 API (/api/*)
// ④ 旧版官方接口同源代理 (/v1/*，保留兼容)
// 用法： npm start  或  node serve.js

const http = require('http');
const https = require('https');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { exec } = require('child_process');
const providers = require('./lib/providers');
const { Archive } = require('./lib/archive');

const PORT = process.env.PORT || 9119;
// 默认只监听本机：生成端点会带着 API Key 转发到上游，不能暴露给局域网。
// 需要给别的设备用时显式设置 HOST=0.0.0.0。
const HOST = process.env.HOST || '127.0.0.1';
const UPSTREAM_HOST = 'token.sensenova.cn';
const ROOT = __dirname;
const DIST_DIR = path.join(ROOT, 'dist');
const INDEX = path.join(DIST_DIR, 'index.html');
// 测试时用 SENSENOVA_OUT_DIR 指到临时目录，避免动到真实归档
const OUT_DIR = path.resolve(process.env.SENSENOVA_OUT_DIR || path.join(ROOT, 'output'));
// 参考图走 base64，留足空间；测试时用 SENSENOVA_MAX_BODY_BYTES 调小以便测 413
const MAX_BODY_BYTES = Number(process.env.SENSENOVA_MAX_BODY_BYTES) || 150 * 1024 * 1024;
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.ico': 'image/x-icon',
  '.svg': 'image/svg+xml',
};

function extFromFormat(fmt) {
  if (fmt === 'jpeg' || fmt === 'jpg') return '.jpg';
  if (fmt === 'webp') return '.webp';
  return '.png';
}

function extFromMime(mime) {
  const m = String(mime || '').toLowerCase();
  if (m.includes('jpeg') || m.includes('jpg')) return '.jpg';
  if (m.includes('webp')) return '.webp';
  if (m.includes('gif')) return '.gif';
  return '.png';
}

function parseDataUrl(value) {
  const m = /^data:([^;,]+)?(;base64)?,(.*)$/s.exec(String(value || ''));
  if (!m) return null;
  const mime = m[1] || 'image/png';
  const data = m[2] ? m[3] : Buffer.from(decodeURIComponent(m[3]), 'utf8').toString('base64');
  return { buffer: Buffer.from(data, 'base64'), mimeType: mime };
}

async function downloadToBuffer(urlStr, options) {
  let res;
  try {
    res = await fetch(urlStr, { method: 'GET', ...options });
  } catch (e) {
    throw new Error('下载失败：' + e.message, { cause: e });
  }
  if (!res.ok) throw new Error('下载 HTTP ' + res.status);
  const buffer = Buffer.from(await res.arrayBuffer());
  const mimeType = (res.headers.get('content-type') || 'image/png').split(';')[0].trim();
  return { buffer, mimeType };
}

function json(res, code, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(body);
}

/**
 * 把前端传来的参考图描述解析成真实字节。
 * 支持三种来源：归档节点 nodeId（服务端直接读盘，省掉一遍 base64 传输）、
 * 上传/粘贴得到的 dataUrl、外部 http(s) 链接。
 */
async function resolveRef(archive, pid, ref) {
  if (!ref || typeof ref !== 'object') throw new Error('参考图描述无效');
  if (ref.nodeId) {
    const node = archive.node(pid, ref.nodeId);
    if (!node) throw new Error(`参考节点不存在：${ref.nodeId}`);
    const file = path.join(archive.projectDir(pid), path.basename(node.file || ''));
    if (!fs.existsSync(file)) throw new Error(`参考节点图片缺失：${ref.nodeId}`);
    const ext = path.extname(file).toLowerCase();
    return {
      buffer: fs.readFileSync(file),
      mimeType: MIME[ext] || 'image/png',
      source: { nodeId: ref.nodeId },
    };
  }
  if (ref.dataUrl) {
    const parsed = parseDataUrl(ref.dataUrl);
    if (!parsed) throw new Error('参考图 data URL 无法解析');
    return { ...parsed, source: { upload: true } };
  }
  if (ref.url) {
    const u = new URL(ref.url);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') throw new Error('参考图链接只支持 http/https');
    const got = await downloadToBuffer(ref.url);
    u.username = u.password = u.search = u.hash = '';
    return { ...got, source: { url: u.href } };
  }
  throw new Error('参考图缺少 nodeId / dataUrl / url');
}

function redactSecret(value, secret) {
  if (typeof value !== 'string' || typeof secret !== 'string' || secret.length < 8) return value;
  return value.split(secret).join('[redacted]');
}

// ---- 生成：服务端统一发请求 + 直接归档 ----
// POST /api/projects/<pid>/generate
// body: { protocol, baseUrl, apiKey, model, prompt, refs, params, parentId }
// 返回: { nodes, text, revisedPrompt, usage, elapsedMs }
async function performGenerate(body, pid, archive, options = {}) {
  const refs = Array.isArray(body.refs) ? body.refs : [];
  let protocol = body.protocol;
  let baseUrl = body.baseUrl;
  let apiKey = body.apiKey;
  if (typeof options.resolveAuth === 'function') {
    let resolved;
    try {
      resolved = await options.resolveAuth({
        provider: body.provider || null,
        protocol: body.protocol || null,
        model: body.model || null,
      });
    } catch (e) {
      const err = new Error(redactSecret(e?.message || '尚未登录或企业模型凭据不可用，请先登录后重试', apiKey));
      err.status = e?.status && e.status >= 400 && e.status < 600 ? e.status : 401;
      err.detail = redactSecret(e?.detail || '', apiKey);
      throw err;
    }
    if (!resolved || !resolved.apiKey || !resolved.baseUrl) {
      const err = new Error(redactSecret(resolved?.error || '尚未登录或企业模型凭据不可用，请先登录后重试', apiKey));
      err.status = 401;
      throw err;
    }
    apiKey = resolved.apiKey;
    baseUrl = resolved.baseUrl;
    if (resolved.protocol) protocol = resolved.protocol;
  }

  const limit = providers.maxRefImages(protocol, body.model);
  if (refs.length > limit) {
    const err = new Error(`参考图最多 ${limit} 张，收到 ${refs.length} 张`);
    err.status = 400;
    throw err;
  }

  const normalizedBody = { ...body, protocol };
  const taskId = archive.startTask(pid, normalizedBody);
  const images = [];
  try {
    for (const ref of refs) images.push(await resolveRef(archive, pid, ref));
  } catch (e) {
    archive.finishTask(taskId, 'failed', 400);
    const err = new Error(`参考图读取失败：${redactSecret(e.message, apiKey)}`);
    err.status = 400;
    throw err;
  }

  const started = Date.now();
  let result;
  try {
    result = await providers.generate({
      protocol,
      baseUrl,
      apiKey,
      model: body.model,
      prompt: body.prompt,
      images,
      params: body.params || {},
      timeoutMs: body.timeoutMs,
    });
  } catch (e) {
    const status = e.status && e.status >= 400 && e.status < 600 ? e.status : 502;
    archive.finishTask(taskId, 'failed', status);
    const err = new Error(redactSecret(e.message || '生成失败', apiKey));
    err.status = status;
    err.detail = redactSecret(e.detail || '', apiKey);
    err.upstream = e.upstream || null;
    throw err;
  }

  const elapsedMs = Date.now() - started;
  const resultText = redactSecret(result.text || '', apiKey);
  const resultRevisedPrompt = redactSecret(result.revisedPrompt || '', apiKey);
  let nodes;
  try {
    nodes = archive.append(
      pid,
      result.images.map((img) => ({
        buffer: img.buffer,
        ext: extFromMime(img.mimeType),
        size: img.size || result.size,
      })),
      {
        ...nodeFields(normalizedBody),
        parentId: body.parentId || images.find((i) => i.source?.nodeId)?.source.nodeId || null,
        mode: images.length ? 'edit' : 'generate',
        refs: images.map((i) => i.source),
        text: resultText,
        revisedPrompt: resultRevisedPrompt,
        usage: result.usage || null,
        elapsedMs,
      },
      { taskId, apiKey },
    );
  } catch (error) {
    archive.finishTask(taskId, 'failed', error.statusCode || 500);
    throw error;
  }

  return {
    nodes,
    taskId,
    size: result.size || nodes[0]?.size || null,
    text: resultText,
    revisedPrompt: resultRevisedPrompt,
    usage: result.usage || null,
    elapsedMs,
    upstream: result.upstream || null,
  };
}

async function handleGenerate(body, reply, pid, archive, options = {}) {
  try {
    const data = await performGenerate(body, pid, archive, options);
    return reply.code(200).send(data);
  } catch (e) {
    const status = e.status || e.statusCode || 500;
    if (status >= 500 && !e.status) throw e;
    return reply.code(status).send({
      error: { message: e.message || '生成失败', detail: e.detail || '', upstream: e.upstream || null },
    });
  }
}

function nodeFields(body) {
  return {
    prompt: body.prompt || '',
    params: body.params || {},
    provider: body.provider || null,
    protocol: body.protocol || null,
    model: body.model || null,
    title: body.title,
  };
}

function registerApi(archive, options = {}) {
  const maxBodyBytes = options.maxBodyBytes || MAX_BODY_BYTES;
  const host = options.host || HOST;
  const app = require('fastify')({ bodyLimit: maxBodyBytes, logger: false });
  app.setErrorHandler((err, req, reply) => {
    const status = err.statusCode || 500;
    reply
      .code(status)
      .send({ error: status >= 500 ? '本地服务处理失败' : status === 413 ? '请求体超过上限' : err.message });
  });
  app.addHook('preValidation', async (req, reply) => {
    if (
      ['PUT', 'POST', 'PATCH'].includes(req.method) &&
      (!req.body || typeof req.body !== 'object' || Array.isArray(req.body))
    )
      return reply.code(400).send({ error: 'invalid json body' });
  });
  require('./lib/provider-settings').registerSettings(app, archive.db, {
    managedProviders: options.managedProviders,
  });
  app.get('/api/health', async () => ({
    ok: true,
    protocols: providers.PROTOCOLS,
    host,
    managed: typeof options.managedProviders === 'function',
  }));
  app.get('/api/projects', async () => ({ projects: archive.projects() }));
  const update = async (req, reply) => {
    const { body } = req;
    const pid = req.params.pid;
    if (pid) archive.requireProject(pid);
    const name = pid && body.name == null ? null : String(body.name || '').trim();
    if (name === '') return reply.code(400).send({ error: '项目名称不能为空' });
    if (name?.length > 80) return reply.code(400).send({ error: '项目名称不能超过 80 个字符' });
    const note =
      pid && body.note == null
        ? null
        : String(body.note || '')
            .trim()
            .slice(0, 500);
    return { project: pid ? archive.updateProject(pid, name, note) : archive.createProject(name, note) };
  };
  app.post('/api/projects', update);
  app.patch('/api/projects/:pid', update);
  app.delete('/api/projects/:pid', async ({ params }) => {
    archive.requireProject(params.pid);
    return { ok: true, trashed: archive.deleteProject(params.pid) };
  });
  const prefix = '/api/projects/:pid';
  const project = ({ params }) => {
    const pid = params.pid ?? archive.projects()[0]?.id;
    archive.requireProject(pid);
    return pid;
  };
  app.get(prefix + '/tasks', async (req) => ({ tasks: archive.tasks(project(req)) }));
  app.post(prefix + '/generate', async (req, reply) => handleGenerate(req.body, reply, project(req), archive, options));
  // 旧版端点始终使用首个项目。
  for (const base of [prefix, '/api']) {
    app.get(base + '/tree', async (req) => ({ tree: archive.tree(project(req)) }));
    app.delete(base + '/node/:id', async (req) => {
      archive.deleteNode(project(req), req.params.id);
      return { ok: true };
    });
    app.get(base + '/image/:id', async (req, reply) => {
      const pid = project(req);
      const node = archive.node(pid, req.params.id.replace(/\.\w+$/, ''));
      if (!node) return reply.code(404).send({ error: 'node not found' });
      const file = path.join(archive.projectDir(pid), path.basename(node.file || ''));
      if (!fs.existsSync(file)) return reply.code(404).send({ error: 'file missing' });
      return reply
        .type(MIME[path.extname(file).toLowerCase()] || 'application/octet-stream')
        .send(fs.createReadStream(file));
    });
    app.post(base + '/save', async (req, reply) => {
      const pid = project(req);
      const body = req.body;
      let buffer;
      try {
        if (body.imageBase64) {
          buffer = Buffer.from(body.imageBase64.slice(body.imageBase64.indexOf(',') + 1), 'base64');
        } else if (body.imageUrl) {
          if (new URL(body.imageUrl).protocol !== 'https:') throw new Error('需要 HTTPS 地址');
          ({ buffer } = await downloadToBuffer(body.imageUrl, { redirect: 'error' }));
        } else {
          return reply.code(400).send({ error: 'need imageBase64 or imageUrl' });
        }
      } catch (e) {
        return reply.code(502).send({ error: 'save image failed: ' + e.message });
      }
      if (!buffer.length) return reply.code(400).send({ error: 'empty image' });
      const ext = extFromFormat(body.params?.output_format);
      const [node] = archive.append(
        pid,
        [{ buffer, ext, size: body.size }],
        {
          ...nodeFields(body),
          parentId: body.parentId || null,
          mode: body.mode || 'generate',
          elapsedMs: body.elapsedMs ?? null,
          usage: body.usage || null,
        },
        { apiKey: body.apiKey },
      );
      return { node };
    });
  }
  return app;
}

// ---- 前端页面（构建产物 dist/）----
function serveApp(res, indexPath = INDEX) {
  if (!fs.existsSync(indexPath)) {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    return res.end(
      '<!doctype html><meta charset="utf-8"><body style="background:#0b0b0e;color:#edeef2;font:14px/1.7 system-ui;padding:48px;max-width:640px;margin:auto">' +
        '<h2 style="font-weight:600">前端尚未构建</h2>' +
        '<p style="color:#a2a3b0">先执行 <code style="background:#17171d;padding:2px 6px;border-radius:4px">npm run build</code> 生成 dist/，' +
        '或者用 <code style="background:#17171d;padding:2px 6px;border-radius:4px">npm run dev</code> 打开开发服务器（http://localhost:5173，自带热更新与 /api /v1 代理）。</p>' +
        '<p style="color:#6d6e7e">当前地址 /api/tree 与 /v1/* 代理仍可正常使用。</p></body>',
    );
  }
  return serveFile(indexPath, res);
}

// ---- output/ 目录浏览 ----
const escHtml = (s) =>
  String(s).replace(/[<>&"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' })[c]);

function serveOutput(res, rawPath, archive, outDir = OUT_DIR, accessToken = '') {
  const tokQuery = accessToken ? `?token=${encodeURIComponent(accessToken)}` : '';
  const rel = rawPath.replace(/^\/output\/?/, '');
  if (rel) {
    const f = path.normalize(path.join(outDir, rel));
    if (!f.startsWith(archive.projectsDir + path.sep) || !fs.existsSync(f)) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      return res.end('404 Not Found: ' + rawPath);
    }
    if (fs.statSync(f).isFile()) return serveFile(f, res);
    // 目录列表（projects/<pid>/）
    const entries = fs.readdirSync(f).sort();
    const links = entries
      .map(
        (name) =>
          `<li><a href="/output/${escHtml(rel.replace(/\/$/, ''))}/${encodeURIComponent(name)}${tokQuery}" style="color:#cfe0ff">${escHtml(name)}</a></li>`,
      )
      .join('');
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    return res.end(
      '<!doctype html><meta charset="utf-8"><title>output/ · 本地归档</title>' +
        '<body style="background:#0b0b0e;color:#edeef2;font:13px/1.7 ui-monospace,monospace;padding:32px;margin:0">' +
        `<p><a href="/output/${tokQuery}" style="color:#a2a3b0">← 所有项目</a></p>` +
        `<h1 style="font-size:15px;font-weight:600">output/${escHtml(rel)}</h1>` +
        `<ul style="padding-left:18px">${links || '<li style="color:#6d6e7e">空目录</li>'}</ul></body>`,
    );
  }

  const projects = archive.projects();
  let totalNodes = 0;
  const sections = projects
    .map((p) => {
      const tree = archive.tree(p.id).reverse();
      totalNodes += tree.length;
      const cards = tree
        .map(
          (n) =>
            `<figure style="margin:0"><a href="/output/projects/${escHtml(p.id)}/${encodeURIComponent(n.file)}${tokQuery}" target="_blank">` +
            `<img src="/api/projects/${escHtml(p.id)}/image/${escHtml(n.id)}${tokQuery}" alt="${escHtml(n.id)}" style="width:100%;aspect-ratio:1;object-fit:cover;border-radius:8px;border:1px solid #26262f;display:block"></a>` +
            `<figcaption style="font:11px/1.5 ui-monospace,monospace;color:#a2a3b0;margin-top:6px">` +
            `<b style="color:#cfe0ff">${escHtml(n.id)}</b> · ${n.mode === 'edit' ? '编辑' : '生成'} · ${escHtml((n.params && n.params.size) || n.model || 'auto')}<br>` +
            `<span style="color:#6d6e7e">${escHtml((n.prompt || '').slice(0, 40))}</span></figcaption></figure>`,
        )
        .join('');
      return (
        `<section style="margin:0 0 28px">` +
        `<div style="display:flex;align-items:baseline;gap:8px;margin:0 0 10px">` +
        `<h2 style="font:600 13.5px/1.4 system-ui;margin:0">${escHtml(p.name)}</h2>` +
        `<a href="/output/projects/${escHtml(p.id)}/${tokQuery}" style="font:10.5px ui-monospace,monospace;color:#6d6e7e;text-decoration:none">${escHtml(p.id)} · ${tree.length} 节点 · 目录 →</a></div>` +
        (tree.length
          ? `<div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:16px;max-width:1200px">${cards}</div>`
          : '<p style="color:#6d6e7e;font-size:12px;margin:0">这个项目还没有节点。</p>') +
        '</section>'
      );
    })
    .join('');

  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
  res.end(
    '<!doctype html><meta charset="utf-8"><title>output/ · 本地归档</title>' +
      '<body style="background:#0b0b0e;color:#edeef2;font:14px/1.6 system-ui;padding:32px;margin:0">' +
      `<h1 style="font-size:16px;font-weight:600;margin:0 0 4px">本地归档 output/</h1>` +
      `<p style="color:#6d6e7e;font-size:12px;margin:0 0 24px">${projects.length} 个项目 · ${totalNodes} 个节点</p>` +
      (sections || '<p style="color:#6d6e7e">还没有项目。</p>') +
      '</body>',
  );
}

// ---- 静态文件 ----
function serveFile(file, res) {
  fs.readFile(file, (err, buf) => {
    if (err) {
      res.writeHead(500, { 'Content-Type': 'text/plain' });
      return res.end('read error: ' + err.message);
    }
    const ext = path.extname(file).toLowerCase();
    res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
    res.end(buf);
  });
}

// ---- 旧版官方接口代理（保留兼容：/v1/* → 商汤上游）----
function proxyToUpstream(req, res) {
  const chunks = [];
  req.on('data', (c) => chunks.push(c));
  req.on('error', () => {
    res.writeHead(400);
    res.end('bad request');
  });
  req.on('end', () => {
    const body = Buffer.concat(chunks);
    const headers = { ...req.headers };
    headers['host'] = UPSTREAM_HOST;
    delete headers['content-length'];
    delete headers['connection'];
    if (body.length) headers['content-length'] = String(body.length);

    const proxyReq = https.request(
      { host: UPSTREAM_HOST, port: 443, path: req.url, method: req.method, headers },
      (proxyRes) => {
        const h = { ...proxyRes.headers };
        delete h['content-length'];
        delete h['transfer-encoding'];
        h['access-control-allow-origin'] = '*';
        res.writeHead(proxyRes.statusCode || 502, h);
        proxyRes.pipe(res);
      },
    );
    proxyReq.on('error', (e) => {
      res.writeHead(502, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ error: { message: 'proxy upstream error: ' + e.message } }));
    });
    if (body.length) proxyReq.write(body);
    proxyReq.end();
  });
}

function tokenEquals(actual, expected) {
  if (typeof actual !== 'string' || typeof expected !== 'string') return false;
  const a = Buffer.from(actual, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function readCookie(req, name) {
  const header = req.headers.cookie;
  if (!header) return '';
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    if (part.slice(0, idx).trim() !== name) continue;
    try {
      return decodeURIComponent(part.slice(idx + 1).trim());
    } catch {
      return '';
    }
  }
  return '';
}

function hasValidAccessToken(req, expected, parsedUrl) {
  if (!expected) return true;
  const headerToken = typeof req.headers['x-studio-token'] === 'string' ? req.headers['x-studio-token'].trim() : '';
  if (tokenEquals(headerToken, expected)) return true;
  if (tokenEquals(readCookie(req, 'studio_token'), expected)) return true;
  if (req.method === 'GET') {
    const queryToken = parsedUrl?.searchParams?.get('token');
    if (tokenEquals(queryToken, expected)) return true;
  }
  return false;
}

// ---- 主服务 ----
function createServer(options = {}) {
  const outDir = path.resolve(options.outDir || OUT_DIR);
  const distDir = path.resolve(options.distDir || DIST_DIR);
  const indexPath = path.join(distDir, 'index.html');
  const accessToken =
    typeof options.accessToken === 'string' && options.accessToken.trim() ? options.accessToken.trim() : '';
  const managedProviders = typeof options.managedProviders === 'function';
  if (options.port != null) providers.setSelfPort(options.port);
  else providers.setSelfPort(PORT);
  const archive = new Archive(outDir);
  const app = registerApi(archive, options);
  const ready = app.ready();
  const inFlightGenerates = new Set();
  const server = http.createServer((req, res) => {
    if (!accessToken) {
      res.setHeader('Access-Control-Allow-Origin', '*');
      res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,DELETE,PATCH,OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Authorization,Content-Type,Accept');
      res.setHeader('Access-Control-Max-Age', '86400');
      if (req.method === 'OPTIONS') {
        res.writeHead(204);
        return res.end();
      }
    }

    let rawPath;
    let parsedUrl;
    try {
      parsedUrl = new URL(req.url, 'http://127.0.0.1');
      rawPath = decodeURIComponent(parsedUrl.pathname);
    } catch {
      return json(res, 400, { error: 'invalid path' });
    }

    if (accessToken && (rawPath === '/' || rawPath === '/index.html')) {
      const qToken = parsedUrl.searchParams.get('token');
      if (qToken && tokenEquals(qToken, accessToken)) {
        res.setHeader('Set-Cookie', `studio_token=${encodeURIComponent(accessToken)}; HttpOnly; SameSite=Lax; Path=/`);
      }
    }

    if (rawPath === '/' || rawPath === '/index.html') return serveApp(res, indexPath);
    if (rawPath.startsWith('/v1/')) {
      if (accessToken || managedProviders) return json(res, 404, { error: 'not found' });
      return proxyToUpstream(req, res);
    }
    if (rawPath.startsWith('/api/')) {
      if (accessToken && !hasValidAccessToken(req, accessToken, parsedUrl))
        return json(res, 401, { error: 'unauthorized' });
      if (rawPath.startsWith('/api/providers')) {
        res.removeHeader('Access-Control-Allow-Origin');
        const origin = req.headers.origin;
        if (
          origin &&
          origin !== 'http://' + req.headers.host &&
          !/^http:\/\/(localhost|127\.0\.0\.1):5173$/.test(origin)
        )
          return json(res, 403, { error: '仅允许本地页面设置供应商' });
      }
      return ready.then(() => app.routing(req, res)).catch(() => json(res, 500, { error: '服务初始化失败' }));
    }
    if (rawPath === '/output' || rawPath.startsWith('/output/')) {
      if (accessToken && !hasValidAccessToken(req, accessToken, parsedUrl))
        return json(res, 401, { error: 'unauthorized' });
      if (accessToken && parsedUrl.searchParams.get('token')) {
        res.setHeader('Set-Cookie', `studio_token=${encodeURIComponent(accessToken)}; HttpOnly; SameSite=Lax; Path=/`);
      }
      return serveOutput(res, rawPath, archive, outDir, accessToken);
    }

    const f = path.resolve(distDir, '.' + rawPath);
    if (f.startsWith(distDir + path.sep) && fs.existsSync(f) && fs.statSync(f).isFile()) return serveFile(f, res);

    // SPA 回退
    if (fs.existsSync(indexPath)) return serveFile(indexPath, res);

    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('404 Not Found: ' + rawPath);
  });
  server.archive = archive;
  server.generate = (pid, payload) => {
    const targetPid = pid || archive.projects()[0]?.id;
    archive.requireProject(targetPid);
    const task = performGenerate(payload, targetPid, archive, options);
    inFlightGenerates.add(task);
    task.finally(() => inFlightGenerates.delete(task)).catch(() => {});
    return task;
  };
  server.once('listening', () => {
    const addr = server.address();
    if (addr && typeof addr === 'object' && addr.port) providers.setSelfPort(addr.port);
  });
  let closing = null;
  const closeResources = () => {
    closing ??= Promise.allSettled([...inFlightGenerates]).then(async () => {
      try {
        archive.close();
      } catch {
        /* 已关闭 */
      }
      try {
        await app.close();
      } catch {
        /* 已关闭 */
      }
    });
    return closing;
  };
  const nativeClose = server.close.bind(server);
  server.close = (callback) => {
    return nativeClose((err) => {
      void closeResources().then(() => {
        if (typeof callback === 'function') callback(err);
      });
    });
  };
  server.once('close', () => {
    void closeResources();
  });
  return server;
}

if (require.main === module) {
  const server = createServer();
  server.listen(PORT, HOST, () => {
    const shown = HOST === '0.0.0.0' || HOST === '::' ? 'localhost' : HOST;
    const addr = `http://${shown}:${PORT}/`;
    console.log('\n  图像创作台 · 多模型生图 + 时间树归档');
    console.log('  ----------------------------------------------');
    console.log('  页面:     ' + addr);
    console.log('  监听:     ' + HOST + ':' + PORT + (HOST === '127.0.0.1' ? '（仅本机）' : ''));
    console.log('  协议:     ' + providers.PROTOCOLS.join(' / '));
    console.log('  归档目录: ' + server.archive.projectsDir + '  (' + server.archive.projects().length + ' 个项目)');
    console.log('  按 Ctrl+C 停止\n');
    const cmd =
      process.platform === 'win32'
        ? `start "" "${addr}"`
        : process.platform === 'darwin'
          ? `open "${addr}"`
          : `xdg-open "${addr}"`;
    exec(cmd, () => {});
  });
}

module.exports = { createServer };
