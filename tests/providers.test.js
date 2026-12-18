'use strict';
// tests/providers.test.js — 用本地假上游验证协议适配层
// 运行： npm test（即 node --test）
//
// 假上游只负责「记录收到的请求 + 返回各家形状的响应」，
// 用来证明请求体构造、鉴权头、响应解析与归档落盘是对的。
// 它不能证明真实厂商的行为（那需要真实 API Key）。

const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const providers = require('../lib/providers');
const { ProviderError } = providers;

const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);
const PNG_B64 = PNG.toString('base64');
// 只用魔数就能判型，所以这里造的是「头部正确」的最小样本
const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xdb]), Buffer.alloc(16)]);
const JPEG_B64 = JPEG.toString('base64');
const WEBP = Buffer.concat([
  Buffer.from('RIFF', 'latin1'),
  Buffer.alloc(4),
  Buffer.from('WEBPVP8 ', 'latin1'),
  Buffer.alloc(16),
]);
const WEBP_B64 = WEBP.toString('base64');

/** 假上游：按路径返回各家响应，并把请求记下来 */
function startUpstream(handler) {
  const requests = [];
  const server = http.createServer((req, res) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', async () => {
      const raw = Buffer.concat(chunks);
      const entry = {
        method: req.method,
        url: req.url,
        headers: req.headers,
        raw,
        json: null,
      };
      try {
        entry.json = JSON.parse(raw.toString('utf8'));
      } catch {
        /* multipart 等非 JSON */
      }
      requests.push(entry);
      const out = await handler(entry, requests.length);
      if (out === undefined) {
        res.writeHead(404);
        return res.end('no route');
      }
      if (Buffer.isBuffer(out.body)) {
        res.writeHead(out.status || 200, { 'Content-Type': out.mimeType });
        return res.end(out.body);
      }
      res.writeHead(out.status || 200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(out.body));
    });
  });
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      resolve({ server, requests, base: `http://127.0.0.1:${server.address().port}` });
    });
  });
}

const image = (mimeType = 'image/png') => ({ buffer: PNG, mimeType });

// ------------------------------------------------------------ SenseNova

const u16Request = (up) => ({
  protocol: 'sensenova',
  baseUrl: up.base + '/v1',
  apiKey: 'sk-test',
  model: 'sensenova-u1.6-lite',
  prompt: 'a vase',
});

test('sensenova U1.6 文生图：显式默认值、实际尺寸与用量', async (t) => {
  const usage = { input_tokens: 23, output_tokens: 101, total_tokens: 124 };
  const up = await startUpstream(() => ({
    body: { data: [{ b64_json: PNG_B64, size: '2048x2048' }], usage },
  }));
  t.after(() => up.server.close());
  const out = await providers.generate(u16Request(up));
  assert.equal(up.requests.length, 1);
  const req = up.requests[0];
  assert.equal(req.method, 'POST');
  assert.equal(req.url, '/v1/images/generations');
  assert.equal(req.headers.authorization, 'Bearer sk-test');
  assert.equal(req.headers['content-type'], 'application/json');
  assert.deepEqual(req.json, {
    model: 'sensenova-u1.6-lite',
    prompt: 'a vase',
    n: 1,
    size: 'auto',
    response_format: 'b64_json',
    output_format: 'png',
    watermark: true,
    prompt_extend: true,
    self_correction: true,
  });
  assert.deepEqual(out.images, [{ buffer: PNG, mimeType: 'image/png', size: '2048x2048' }]);
  assert.equal(out.size, '2048x2048');
  assert.deepEqual(out.usage, usage);
});

test('sensenova U1.6 编辑：5 张完整参考图、显式关闭开关与 URL 下载', async (t) => {
  const up = await startUpstream(({ url }) => {
    if (url === '/result.webp') return { body: WEBP, mimeType: 'image/webp' };
    return { body: { data: [{ url: up.base + '/result.webp' }], size: '2720x1536' } };
  });
  t.after(() => up.server.close());
  const images = [
    image(),
    { buffer: JPEG, mimeType: 'image/jpeg' },
    { buffer: WEBP, mimeType: 'image/webp' },
    image(),
    image(),
  ];
  const params = {
    n: 1,
    size: '2720x1536',
    output_format: 'webp',
    response_format: 'url',
    watermark: false,
    prompt_extend: false,
    self_correction: false,
  };
  const out = await providers.generate({ ...u16Request(up), images, params });
  assert.equal(up.requests.length, 2);
  const [req, download] = up.requests;
  assert.equal(req.method, 'POST');
  assert.equal(req.url, '/v1/images/edits');
  assert.equal(req.headers['content-type'], 'application/json');
  assert.deepEqual(req.json, {
    model: 'sensenova-u1.6-lite',
    prompt: 'a vase',
    ...params,
    images: images.map(({ mimeType, buffer }) => ({
      image_url: `data:${mimeType};base64,${buffer.toString('base64')}`,
    })),
  });
  assert.equal(download.method, 'GET');
  assert.equal(download.url, '/result.webp');
  assert.equal(download.headers.authorization, undefined);
  assert.deepEqual(out.images, [{ buffer: WEBP, mimeType: 'image/webp', size: '2720x1536' }]);
});

test('sensenova U1.6 支持宽高和比例边界，以及 1 张参考图', async (t) => {
  const up = await startUpstream(() => ({ body: { data: [{ b64_json: JPEG_B64 }] } }));
  t.after(() => up.server.close());
  for (const size of ['512x1536', '1536x512', '4096x4096', '1568x1056']) {
    const params = { size, output_format: 'jpeg', self_correction: false };
    await providers.generate({ ...u16Request(up), images: [image()], params });
    const req = up.requests.at(-1);
    assert.equal(req.url, '/v1/images/edits');
    assert.equal(req.json.size, size);
    assert.equal(req.json.output_format, 'jpeg');
    assert.equal(req.json.self_correction, false);
    assert.equal(req.json.prompt_extend, true);
  }
});

test('sensenova U1.6 拒绝数量、参考图和参数越界，不发上游请求', async (t) => {
  const up = await startUpstream(() => ({ body: { data: [{ b64_json: PNG_B64 }] } }));
  t.after(() => up.server.close());
  const request = u16Request(up);
  await assert.rejects(providers.generate({ ...request, images: Array(6).fill(image()) }), {
    name: 'ProviderError',
    status: 400,
    message: /最多 5 张/,
  });
  const invalid = {
    n: [0, 2, 1.5, '2'],
    size: ['', '512X512', '512x512px', '480x512', '4096x4128', '513x512', '512x513', '512x1568', '1568x512'],
    output_format: ['jpg'],
    response_format: ['base64'],
    watermark: ['false'],
    prompt_extend: [0],
    self_correction: [null],
  };
  for (const [key, values] of Object.entries(invalid)) {
    for (const value of values) {
      await assert.rejects(providers.generate({ ...request, params: { [key]: value } }), {
        name: 'ProviderError',
        status: 400,
        message: new RegExp(key),
      });
    }
  }
  assert.equal(up.requests.length, 0);
});

test('sensenova 文生图：路径、鉴权、参数与 b64 解析', async () => {
  const up = await startUpstream(() => ({ body: { data: [{ b64_json: PNG_B64 }] } }));
  try {
    const out = await providers.generate({
      protocol: 'sensenova',
      baseUrl: up.base + '/v1',
      apiKey: 'sk-test',
      model: 'sensenova-u1.5-lite',
      prompt: 'a cat',
      params: { size: '2048x2048', output_format: 'png', watermark: false },
    });
    assert.equal(out.images.length, 1);
    assert.ok(out.images[0].buffer.equals(PNG));
    const req = up.requests[0];
    assert.equal(req.url, '/v1/images/generations');
    assert.equal(req.headers.authorization, 'Bearer sk-test');
    assert.equal(req.json.model, 'sensenova-u1.5-lite');
    assert.equal(req.json.size, '2048x2048');
    assert.equal(req.json.watermark, false);
    assert.equal(req.json.output_format, 'png');
  } finally {
    up.server.close();
  }
});

test('sensenova U1.5 编辑：保留多图请求、逐图尺寸和完整参考图', async () => {
  const up = await startUpstream(() => ({
    body: {
      data: [
        { b64_json: JPEG_B64, size: '1536x2720' },
        { b64_json: JPEG_B64, size: '2048x2048' },
      ],
    },
  }));
  try {
    const out = await providers.generate({
      protocol: 'sensenova',
      baseUrl: up.base + '/v1',
      apiKey: 'sk-test',
      model: 'sensenova-u1.5-lite',
      prompt: 'make it snowy',
      images: Array(6).fill(image('image/jpeg')),
      params: { size: 'auto', output_format: 'jpeg', n: 2, self_correction: true },
    });
    const req = up.requests[0];
    assert.equal(req.url, '/v1/images/edits');
    assert.equal(req.json.images.length, 6);
    assert.equal(req.json.n, 2);
    assert.deepEqual(
      out.images.map((img) => img.size),
      ['1536x2720', '2048x2048'],
    );
    assert.equal('self_correction' in req.json, false);
    assert.match(req.json.images[0].image_url, /^data:image\/jpeg;base64,/);
    assert.equal(req.json.output_format, 'jpeg', '编辑接口同样要带 output_format（真实上游已验证）');
  } finally {
    up.server.close();
  }
});

test('响应不带 mime_type 时按字节判型：b64 的 JPEG 不能被当成 PNG 落盘', async () => {
  const up = await startUpstream(() => ({ body: { data: [{ b64_json: JPEG_B64 }] } }));
  try {
    const out = await providers.generate({
      protocol: 'sensenova',
      baseUrl: up.base + '/v1',
      apiKey: 'sk-test',
      model: 'sensenova-u1.5-lite',
      prompt: 'a cat',
      params: { output_format: 'jpeg' },
    });
    assert.equal(out.images[0].mimeType, 'image/jpeg');
  } finally {
    up.server.close();
  }
});

test('sensenova 旧版 Base URL（本服务端口的代理）不再绕回自己，本机其它端口的中转照常用', () => {
  providers.setSelfPort(9119);
  assert.equal(providers._internal.sensenovaBase('http://localhost:9119/v1'), 'https://token.sensenova.cn/v1');
  assert.equal(providers._internal.sensenovaBase('http://127.0.0.1:9119/v1/'), 'https://token.sensenova.cn/v1');
  assert.equal(providers._internal.sensenovaBase('http://127.0.0.1:7788/v1'), 'http://127.0.0.1:7788/v1');
  assert.equal(providers._internal.sensenovaBase('https://relay.example.com/v1'), 'https://relay.example.com/v1');
});

// ------------------------------------------------------------ OpenAI Images

test('openai-images 文生图：JSON 请求体与字段映射', async () => {
  const up = await startUpstream(() => ({
    body: { data: [{ b64_json: PNG_B64 }], usage: { total_tokens: 42 } },
  }));
  try {
    const out = await providers.generate({
      protocol: 'openai-images',
      baseUrl: up.base + '/v1',
      apiKey: 'sk-openai',
      model: 'gpt-image-2.5-sunburst',
      prompt: 'a dog',
      params: {
        size: '1536x1024',
        quality: 'high',
        output_format: 'webp',
        n: 2,
        background: 'transparent',
        output_compression: 80,
      },
    });
    assert.equal(out.images.length, 1);
    assert.deepEqual(out.usage, { total_tokens: 42 });
    const req = up.requests[0];
    assert.equal(req.url, '/v1/images/generations');
    assert.equal(req.headers.authorization, 'Bearer sk-openai');
    assert.deepEqual(req.json, {
      model: 'gpt-image-2.5-sunburst',
      prompt: 'a dog',
      n: 2,
      size: '1536x1024',
      quality: 'high',
      output_format: 'webp',
      background: 'transparent',
      output_compression: 80,
    });
  } finally {
    up.server.close();
  }
});

test('openai-images 编辑：先发 JSON（images[].image_url）', async () => {
  const up = await startUpstream(() => ({ body: { data: [{ b64_json: PNG_B64 }] } }));
  try {
    await providers.generate({
      protocol: 'openai-images',
      baseUrl: up.base + '/v1',
      apiKey: 'sk-openai',
      model: 'gpt-image-2',
      prompt: 'add a hat',
      images: [image(), image('image/webp')],
      params: { quality: 'medium' },
    });
    assert.equal(up.requests.length, 1, 'JSON 成功时不应再发 multipart');
    const req = up.requests[0];
    assert.equal(req.url, '/v1/images/edits');
    assert.equal(req.json.images.length, 2);
    assert.match(req.json.images[0].image_url, /^data:image\/png;base64,/);
    assert.match(req.json.images[1].image_url, /^data:image\/webp;base64,/);
  } finally {
    up.server.close();
  }
});

test('openai-images 编辑：JSON 被拒时用 multipart image[] 兜底', async () => {
  const up = await startUpstream((entry) => {
    if (entry.headers['content-type'] === 'application/json') {
      return { status: 400, body: { error: { message: 'unknown field images' } } };
    }
    return { body: { data: [{ b64_json: PNG_B64 }] } };
  });
  try {
    const out = await providers.generate({
      protocol: 'openai-images',
      baseUrl: up.base + '/v1',
      apiKey: 'sk-openai',
      model: 'gpt-image-2',
      prompt: 'add a hat',
      images: [image()],
      params: {},
    });
    assert.equal(out.images.length, 1);
    assert.equal(up.requests.length, 2);
    const second = up.requests[1];
    assert.match(second.headers['content-type'], /^multipart\/form-data/);
    assert.match(second.raw.toString('latin1'), /name="image\[\]"/);
    assert.match(second.raw.toString('latin1'), /name="model"/);
    assert.match(second.raw.toString('latin1'), /name="prompt"/);
  } finally {
    up.server.close();
  }
});

test('openai-images 编辑：鉴权失败不重试，直接抛错', async () => {
  const up = await startUpstream(() => ({ status: 401, body: { error: { message: 'Incorrect API key provided' } } }));
  try {
    await assert.rejects(
      providers.generate({
        protocol: 'openai-images',
        baseUrl: up.base + '/v1',
        apiKey: 'bad',
        model: 'gpt-image-2',
        prompt: 'x',
        images: [image()],
      }),
      (err) => {
        assert.ok(err instanceof ProviderError);
        assert.equal(err.status, 401);
        assert.match(err.message, /Incorrect API key/);
        return true;
      },
    );
    assert.equal(up.requests.length, 1);
  } finally {
    up.server.close();
  }
});

// ------------------------------------------------------------ OpenAI 兼容 chat

test('openai-chat：message.images 里的 data URL 能解析', async () => {
  const up = await startUpstream(() => ({
    body: {
      choices: [
        {
          message: {
            content: '好的',
            images: [{ type: 'image_url', image_url: { url: `data:image/png;base64,${PNG_B64}` } }],
          },
        },
      ],
    },
  }));
  try {
    const out = await providers.generate({
      protocol: 'openai-chat',
      baseUrl: up.base + '/v1',
      apiKey: 'sk-relay',
      model: 'gemini-nano-banana-2.1',
      prompt: 'a banana',
      images: [image()],
    });
    assert.equal(out.images.length, 1);
    assert.ok(out.images[0].buffer.equals(PNG));
    assert.equal(out.text, '好的');
    const req = up.requests[0];
    assert.equal(req.url, '/v1/chat/completions');
    assert.equal(req.json.messages[0].content[0].type, 'text');
    assert.equal(req.json.messages[0].content[1].type, 'image_url');
    assert.match(req.json.messages[0].content[1].image_url.url, /^data:image\/png;base64,/);
  } finally {
    up.server.close();
  }
});

test('openai-chat：content 数组里的图片块也能解析', async () => {
  const up = await startUpstream(() => ({
    body: {
      choices: [
        {
          message: {
            content: [
              { type: 'text', text: 'done' },
              { type: 'image_url', image_url: { url: `data:image/webp;base64,${WEBP_B64}` } },
            ],
          },
        },
      ],
    },
  }));
  try {
    const out = await providers.generate({
      protocol: 'openai-chat',
      baseUrl: up.base + '/v1',
      apiKey: 'k',
      model: 'm',
      prompt: 'p',
    });
    assert.equal(out.images[0].mimeType, 'image/webp');
    assert.equal(out.text, 'done');
  } finally {
    up.server.close();
  }
});

// ------------------------------------------------------------ Gemini

test('gemini-interactions：请求头、input 结构与 steps 解析', async () => {
  const up = await startUpstream(() => ({
    body: {
      id: 'inter_1',
      status: 'completed',
      steps: [
        { type: 'thought', summary: [{ type: 'text', text: 'thinking' }] },
        {
          type: 'model_output',
          content: [
            { type: 'text', text: 'Here you go' },
            { type: 'image', mime_type: 'image/png', data: PNG_B64 },
          ],
        },
      ],
      usage: { total_tokens: 1290 },
    },
  }));
  try {
    const out = await providers.generate({
      protocol: 'gemini-interactions',
      baseUrl: up.base,
      apiKey: 'AIza-test',
      model: 'gemini-nano-banana-2.1',
      prompt: 'a nano banana dish',
      images: [image('image/jpeg')],
      params: { aspect_ratio: '16:9', image_size: '2K', output_format: 'jpeg' },
    });
    assert.equal(out.images.length, 1);
    assert.ok(out.images[0].buffer.equals(PNG));
    assert.equal(out.text, 'Here you go', 'thought 步骤里的文字不应混进结果');
    const req = up.requests[0];
    assert.equal(req.url, '/v1beta/interactions');
    assert.equal(req.headers['x-goog-api-key'], 'AIza-test');
    assert.equal(req.headers['api-revision'], '2026-05-20');
    assert.equal(req.json.model, 'gemini-nano-banana-2.1');
    assert.deepEqual(req.json.input[0], { type: 'text', text: 'a nano banana dish' });
    assert.deepEqual(req.json.input[1], { type: 'image', mime_type: 'image/jpeg', data: PNG_B64 });
    assert.deepEqual(req.json.response_format, {
      type: 'image',
      aspect_ratio: '16:9',
      image_size: '2K',
      mime_type: 'image/jpeg',
    });
    assert.equal(req.json.store, false);
  } finally {
    up.server.close();
  }
});

test('gemini-interactions：n>1 时并发发多次单张请求', async () => {
  const up = await startUpstream(() => ({
    body: { steps: [{ type: 'model_output', content: [{ type: 'image', mime_type: 'image/png', data: PNG_B64 }] }] },
  }));
  try {
    const out = await providers.generate({
      protocol: 'gemini-interactions',
      baseUrl: up.base,
      apiKey: 'k',
      model: 'gemini-3-pro-image',
      prompt: 'p',
      params: { n: 3 },
    });
    assert.equal(out.images.length, 3);
    assert.equal(up.requests.length, 3);
  } finally {
    up.server.close();
  }
});

test('gemini-generatecontent：URL、contents/generationConfig 与 inlineData 解析', async () => {
  const up = await startUpstream(() => ({
    body: {
      candidates: [{ content: { parts: [{ text: 'ok' }, { inlineData: { mimeType: 'image/png', data: PNG_B64 } }] } }],
      usageMetadata: { totalTokenCount: 1290 },
    },
  }));
  try {
    const out = await providers.generate({
      protocol: 'gemini-generatecontent',
      baseUrl: up.base + '/v1beta',
      apiKey: 'AIza-test',
      model: 'gemini-3.1-flash-image',
      prompt: 'a cat',
      images: [image()],
      params: { aspect_ratio: '4:5', image_size: '4K' },
    });
    assert.equal(out.images.length, 1);
    assert.equal(out.text, 'ok');
    const req = up.requests[0];
    assert.equal(req.url, '/v1beta/models/gemini-3.1-flash-image:generateContent');
    assert.equal(req.headers['x-goog-api-key'], 'AIza-test');
    assert.equal(req.headers.authorization, 'Bearer AIza-test');
    assert.deepEqual(req.json.generationConfig.responseModalities, ['TEXT', 'IMAGE']);
    assert.deepEqual(req.json.generationConfig.imageConfig, { aspectRatio: '4:5', imageSize: '4K' });
    assert.deepEqual(req.json.contents[0].parts[1], { inlineData: { mimeType: 'image/png', data: PNG_B64 } });
  } finally {
    up.server.close();
  }
});

test('gemini-generatecontent：安全拦截给出可读错误', async () => {
  const up = await startUpstream(() => ({ body: { promptFeedback: { blockReason: 'SAFETY' }, candidates: [] } }));
  try {
    await assert.rejects(
      providers.generate({
        protocol: 'gemini-generatecontent',
        baseUrl: up.base,
        apiKey: 'k',
        model: 'm',
        prompt: 'p',
      }),
      /安全策略拦截/,
    );
  } finally {
    up.server.close();
  }
});

// ------------------------------------------------------------ 参数校验

test('入口校验：缺 Key / 缺模型 / 协议未知 / 参考图过多', async () => {
  await assert.rejects(
    providers.generate({ protocol: 'openai-images', apiKey: '', model: 'm', prompt: 'p' }),
    /API Key/,
  );
  await assert.rejects(
    providers.generate({ protocol: 'openai-images', apiKey: 'k', model: '', prompt: 'p' }),
    /模型 ID/,
  );
  await assert.rejects(providers.generate({ protocol: 'nope', apiKey: 'k', model: 'm', prompt: 'p' }), /不支持的协议/);
  const many = Array.from({ length: 15 }, () => image());
  await assert.rejects(
    providers.generate({ protocol: 'openai-images', apiKey: 'k', model: 'm', prompt: 'p', images: many }),
    /最多 14 张/,
  );
});

test('Base URL 只允许 http/https', () => {
  assert.throws(() => providers._internal.normalizeBaseUrl('file:///etc/passwd', ''), /只支持 http/);
  assert.throws(() => providers._internal.normalizeBaseUrl('not a url', ''), /不是合法地址/);
});

// ------------------------------------------------------------ 端到端（真实 HTTP + 临时归档目录）

test('端到端：/api/projects/<pid>/generate 生成并归档，参考图按 nodeId 读盘', async () => {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sensenova-e2e-'));
  process.env.SENSENOVA_OUT_DIR = outDir;
  delete require.cache[require.resolve('../serve.js')];
  const { createServer } = require('../serve.js');

  const up = await startUpstream((entry) => {
    if (entry.json?.model === 'nope') return { status: 404, body: { error: { message: 'model not found' } } };
    if (entry.url === '/v1/images/generations') return { body: { data: [{ b64_json: PNG_B64 }] } };
    if (entry.url === '/v1/images/edits') return { body: { data: [{ b64_json: PNG_B64 }] } };
    return undefined;
  });
  const server = createServer();
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;

  const post = async (p, body) => {
    const res = await fetch(base + p, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    return { status: res.status, json: await res.json() };
  };

  try {
    const created = await post('/api/projects', { name: 'e2e', note: '' });
    assert.equal(created.status, 200);
    const pid = created.json.project.id;

    // 第一张：文生图
    const first = await post(`/api/projects/${pid}/generate`, {
      protocol: 'openai-images',
      baseUrl: up.base + '/v1',
      apiKey: 'sk-test',
      model: 'gpt-image-2.5-sunburst',
      prompt: 'first image',
      params: { size: '1024x1024' },
    });
    assert.equal(first.status, 200);
    assert.equal(first.json.nodes.length, 1);
    const n1 = first.json.nodes[0];
    assert.equal(n1.mode, 'generate');
    assert.equal(n1.parentId, null);
    assert.equal(n1.model, 'gpt-image-2.5-sunburst');
    assert.equal(n1.protocol, 'openai-images');
    assert.ok(fs.existsSync(path.join(outDir, 'projects', pid, n1.file)));

    // 第二张：以 n1 为参考图编辑，服务端应直接读盘
    const second = await post(`/api/projects/${pid}/generate`, {
      protocol: 'openai-images',
      baseUrl: up.base + '/v1',
      apiKey: 'sk-test',
      model: 'gpt-image-2.5-sunburst',
      prompt: 'edit it',
      refs: [{ nodeId: n1.id }],
      params: {},
    });
    assert.equal(second.status, 200);
    const n2 = second.json.nodes[0];
    assert.equal(n2.mode, 'edit');
    assert.equal(n2.parentId, n1.id);
    assert.deepEqual(n2.refs, [{ nodeId: n1.id }]);
    const editReq = up.requests.find((r) => r.url === '/v1/images/edits');
    assert.ok(editReq, '应命中 edits 接口');
    assert.match(editReq.json.images[0].image_url, /^data:image\/png;base64,/);

    // 归档可读回
    const img = await fetch(`${base}/api/projects/${pid}/image/${n2.id}`);
    assert.equal(img.status, 200);
    assert.ok(Buffer.from(await img.arrayBuffer()).equals(PNG));

    // 树里有两个节点；旧版 /api/tree 仍映射到第一个项目（这里是 p1，应为空）
    const tree = await (await fetch(`${base}/api/projects/${pid}/tree`)).json();
    assert.equal(tree.tree.length, 2);
    const legacyTree = await (await fetch(`${base}/api/tree`)).json();
    assert.equal(legacyTree.tree.length, 0);
    const health = await (await fetch(`${base}/api/health`)).json();
    assert.equal(health.ok, true);

    // 上游报错要原样带回可读信息
    const bad = await post(`/api/projects/${pid}/generate`, {
      protocol: 'openai-images',
      baseUrl: up.base + '/v1',
      apiKey: 'sk-test',
      model: 'nope',
      prompt: 'x',
      params: {},
    });
    assert.equal(bad.status, 404);
    assert.match(bad.json.error.message, /model not found/);
    assert.equal(bad.json.error.upstream.status, 404);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    up.server.close();
    fs.rmSync(outDir, { recursive: true, force: true });
    delete process.env.SENSENOVA_OUT_DIR;
  }
});

test('端到端：大参考图（8MB data URL）能通过请求体上限', async () => {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sensenova-big-'));
  process.env.SENSENOVA_OUT_DIR = outDir;
  delete require.cache[require.resolve('../serve.js')];
  const { createServer } = require('../serve.js');

  const big = Buffer.alloc(8 * 1024 * 1024, 7);
  const up = await startUpstream(() => ({ body: { data: [{ b64_json: PNG_B64 }] } }));
  const server = createServer();
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    const res = await fetch(`${base}/api/projects/p1/generate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        protocol: 'openai-images',
        baseUrl: up.base + '/v1',
        apiKey: 'k',
        model: 'gpt-image-2',
        prompt: 'big ref',
        refs: [{ dataUrl: `data:image/png;base64,${big.toString('base64')}` }],
        params: {},
      }),
    });
    assert.equal(res.status, 200);
    const req = up.requests[0];
    assert.ok(req.json.images[0].image_url.length > 8 * 1024 * 1024, '参考图应完整送达上游');
  } finally {
    await new Promise((resolve) => server.close(resolve));
    up.server.close();
    fs.rmSync(outDir, { recursive: true, force: true });
    delete process.env.SENSENOVA_OUT_DIR;
  }
});
