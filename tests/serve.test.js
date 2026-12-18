'use strict';
// tests/serve.test.js — 归档 API 与安全防护的端到端测试
// 运行： npm test（即 node --test）
//
// 复用 providers.test.js 的模式：临时归档目录 + 临时端口起真服务，用真实 fetch 打 /api/*。
// 每个用例都先设 SENSENOVA_OUT_DIR 再清 require 缓存（serve.js 在模块加载时读环境变量），
// fresh 目录会自动播种默认项目 p1（见 lib/archive.js）。
// 不打真实上游：/v1 代理的上游域名是硬编码的，只测 CORS 预检这类离线行为。

const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const providers = require('../lib/providers');

const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);
const PNG_B64 = PNG.toString('base64');

// 每个用例独立的临时归档目录 + 独立的 serve.js 模块实例（listen(0) 临时端口）
function withServer(fn, { maxBodyBytes } = {}) {
  return async (t) => {
    const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sensenova-serve-'));
    const previousDir = process.env.SENSENOVA_OUT_DIR;
    const previousLimit = process.env.SENSENOVA_MAX_BODY_BYTES;
    let server;
    try {
      process.env.SENSENOVA_OUT_DIR = outDir;
      if (maxBodyBytes) process.env.SENSENOVA_MAX_BODY_BYTES = String(maxBodyBytes);
      delete require.cache[require.resolve('../serve.js')];
      const { createServer } = require('../serve.js');
      server = createServer();
      await new Promise((r) => server.listen(0, '127.0.0.1', r));
      const base = `http://127.0.0.1:${server.address().port}`;
      await fn(base, outDir, t);
    } finally {
      if (server) {
        await new Promise((resolve) => {
          server.close(resolve);
          server.closeAllConnections?.();
        });
      }
      if (previousDir === undefined) delete process.env.SENSENOVA_OUT_DIR;
      else process.env.SENSENOVA_OUT_DIR = previousDir;
      if (previousLimit === undefined) delete process.env.SENSENOVA_MAX_BODY_BYTES;
      else process.env.SENSENOVA_MAX_BODY_BYTES = previousLimit;
      fs.rmSync(outDir, { recursive: true, force: true });
    }
  };
}

function query(outDir, sql) {
  const db = new DatabaseSync(path.join(outDir, 'studio.db'), { readOnly: true });
  try {
    return db.prepare(sql).all();
  } finally {
    db.close();
  }
}

async function req(base, method, p, body) {
  const res = await fetch(base + p, {
    method,
    headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    /* 非 JSON 响应（图片 / HTML / 纯文本 404） */
  }
  return { status: res.status, json, text, headers: res.headers };
}

// 路径穿越用例必须绕过 fetch 的 URL 归一化：用原始 http 请求把 %2f 原样发过去
function rawReq(base, method, rawPath) {
  return new Promise((resolve, reject) => {
    const { hostname, port } = new URL(base);
    const r = http.request({ hostname, port, method, path: rawPath }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () =>
        resolve({ status: res.statusCode, body: Buffer.concat(chunks).toString('utf8'), headers: res.headers }),
      );
    });
    r.on('error', reject);
    r.end();
  });
}

test(
  'GET /api/health 返回协议列表与绑定 host',
  withServer(async (base) => {
    const { status, json } = await req(base, 'GET', '/api/health');
    assert.equal(status, 200);
    assert.equal(json.ok, true);
    assert.ok(Array.isArray(json.protocols) && json.protocols.length > 0);
    assert.ok(json.protocols.includes('sensenova'));
    assert.equal(typeof json.host, 'string');
  }),
);

test(
  '项目创建与改名：响应、写盘与校验分支',
  withServer(async (base, outDir) => {
    // fresh 目录已播种 p1，新项目应排到 p2
    const created = await req(base, 'POST', '/api/projects', { name: '测试项目', note: '备注' });
    assert.equal(created.status, 200);
    const pid = created.json.project.id;
    assert.match(pid, /^p\d+$/);
    assert.notEqual(pid, 'p1');

    assert.ok(fs.existsSync(path.join(outDir, 'projects', pid)));
    const onDisk = query(outDir, 'SELECT id, name FROM projects');
    assert.ok(onDisk.some((p) => p.id === pid && p.name === '测试项目'));
    assert.equal(query(outDir, 'SELECT * FROM nodes').length, 0);

    // 列表可见，summary 带 nodeCount / cover
    const list = await req(base, 'GET', '/api/projects');
    assert.equal(list.status, 200);
    const summary = list.json.projects.find((p) => p.id === pid);
    assert.ok(summary);
    assert.equal(summary.nodeCount, 0);
    assert.equal(summary.cover, null);

    // 改名 + 备注：必须落盘而不只是回显
    const renamed = await req(base, 'PATCH', `/api/projects/${pid}`, { name: '新名字', note: '新备注' });
    assert.equal(renamed.status, 200);
    assert.equal(renamed.json.project.name, '新名字');
    const after = query(outDir, 'SELECT id, name, note FROM projects');
    assert.equal(after.find((p) => p.id === pid).name, '新名字');
    assert.equal(after.find((p) => p.id === pid).note, '新备注');

    // 校验分支：空白名 / 超长名 / 缺名
    assert.equal((await req(base, 'PATCH', `/api/projects/${pid}`, { name: '   ' })).status, 400);
    assert.equal((await req(base, 'PATCH', `/api/projects/${pid}`, { name: '长'.repeat(81) })).status, 400);
    assert.equal((await req(base, 'POST', '/api/projects', { name: '' })).status, 400);
  }),
);

test(
  '项目删除：目录移入 .trash，最后一个项目不可删',
  withServer(async (base, outDir) => {
    const pid = (await req(base, 'POST', '/api/projects', { name: '待删' })).json.project.id;

    await req(base, 'POST', `/api/projects/${pid}/save`, { imageBase64: PNG_B64 });
    const del = await req(base, 'DELETE', `/api/projects/${pid}`);
    assert.equal(del.status, 200);
    assert.ok(del.json.ok);
    assert.match(del.json.trashed, /^\.trash[/\\]/);

    // 原目录消失，回收站里是完整项目目录
    assert.ok(!fs.existsSync(path.join(outDir, 'projects', pid)));
    assert.deepEqual(fs.readFileSync(path.join(outDir, del.json.trashed, 'n1.png')), PNG);
    assert.equal(query(outDir, 'SELECT trashed FROM projects WHERE trashed IS NOT NULL')[0].trashed, del.json.trashed);

    // 不再出现在列表里；再删 / 再改名都是 404
    const list = await req(base, 'GET', '/api/projects');
    assert.ok(!list.json.projects.some((p) => p.id === pid));
    assert.equal((await req(base, 'DELETE', `/api/projects/${pid}`)).status, 404);
    assert.equal((await req(base, 'PATCH', `/api/projects/${pid}`, { name: 'x' })).status, 404);

    // 只剩播种的 p1：最后一个项目不可删
    const last = await req(base, 'DELETE', '/api/projects/p1');
    assert.equal(last.status, 400);
    assert.match(last.json.error, /至少保留一个项目/);
  }),
);

test(
  '未知项目一律 404',
  withServer(async (base) => {
    assert.equal((await req(base, 'GET', '/api/projects/p999/tree')).status, 404);
    assert.equal((await req(base, 'PATCH', '/api/projects/p999', { name: 'x' })).status, 404);
    assert.equal((await req(base, 'DELETE', '/api/projects/p999')).status, 404);
    assert.equal((await req(base, 'DELETE', '/api/projects/p999/node/n1')).status, 404);
    assert.equal((await req(base, 'GET', '/api/projects/p999/image/n1')).status, 404);
  }),
);

test(
  'save / image 回读 / 节点删除：树与磁盘文件的分离不变量',
  withServer(async (base, outDir) => {
    const saved = await req(base, 'POST', '/api/projects/p1/save', {
      mode: 'generate',
      prompt: '第一张',
      params: {},
      imageBase64: PNG_B64,
    });
    assert.equal(saved.status, 200);
    const node = saved.json.node;
    assert.equal(node.id, 'n1');
    assert.equal(node.file, 'n1.png');

    // 磁盘上就是那张 PNG
    const imgPath = path.join(outDir, 'projects', 'p1', 'n1.png');
    assert.ok(fs.existsSync(imgPath));
    assert.ok(fs.readFileSync(imgPath).equals(PNG));

    // 接口回读字节一致
    const img = await fetch(`${base}/api/projects/p1/image/n1`);
    assert.equal(img.status, 200);
    assert.ok(Buffer.from(await img.arrayBuffer()).equals(PNG));

    // 未知节点 id
    assert.equal((await req(base, 'GET', '/api/projects/p1/image/n999')).status, 404);

    // save 既没有 imageBase64 也没有 imageUrl → 400
    assert.equal((await req(base, 'POST', '/api/projects/p1/save', { prompt: 'x' })).status, 400);

    // 删节点：树空了，但磁盘文件保留（其它分支可能还在引用）
    assert.equal((await req(base, 'DELETE', '/api/projects/p1/node/n1')).status, 200);
    const tree = (await req(base, 'GET', '/api/projects/p1/tree')).json.tree;
    assert.equal(tree.length, 0);
    assert.ok(fs.existsSync(imgPath));
  }),
);

test(
  '旧版路由 /api/tree /api/save /api/image 映射到第一个项目',
  withServer(async (base) => {
    const tree0 = await req(base, 'GET', '/api/tree');
    assert.equal(tree0.status, 200);
    assert.deepEqual(tree0.json.tree, []);

    const saved = await req(base, 'POST', '/api/save', { prompt: '旧版', imageBase64: PNG_B64 });
    assert.equal(saved.status, 200);
    const nid = saved.json.node.id;

    const img = await fetch(`${base}/api/image/${nid}`);
    assert.equal(img.status, 200);
    assert.ok(Buffer.from(await img.arrayBuffer()).equals(PNG));

    // 树挂在 p1 名下
    const tree1 = (await req(base, 'GET', '/api/tree')).json.tree;
    assert.equal(tree1.length, 1);
    assert.equal(tree1[0].id, nid);
  }),
);

test(
  'CORS 预检：OPTIONS 一律 204 + 宽松头',
  withServer(async (base) => {
    const { status, body, headers } = await rawReq(base, 'OPTIONS', '/v1/images/generations');
    assert.equal(status, 204);
    assert.equal(body, '');
    assert.equal(headers['access-control-allow-origin'], '*');
    assert.match(headers['access-control-allow-methods'], /POST/);
    assert.match(headers['access-control-allow-headers'], /Authorization/);
  }),
);

test(
  '路径穿越：output / image id / 静态三处都挡住',
  withServer(async (base) => {
    // /output 有 normalize + startsWith(OUT_DIR) 守卫 → 明确 404
    const out = await rawReq(base, 'GET', '/output/..%2f..%2fpackage.json');
    assert.equal(out.status, 404);

    // image id 的 [\w-]+ 正则拒绝带斜杠的 id → 404
    const api = await rawReq(base, 'GET', '/api/projects/p1/image/..%2fprojects.json');
    assert.equal(api.status, 404);

    // 静态路径同样有 normalize + startsWith 守卫：本机有 dist/ 时会走 SPA 回退（200），
    // CI 无 dist/ 时是 404 —— 两种都合法，但绝不允许把 package.json 的内容回出来
    const stat = await rawReq(base, 'GET', '/..%2f..%2fpackage.json');
    assert.ok(stat.status === 200 || stat.status === 404, '应为 200（SPA 回退）或 404');
    assert.ok(!stat.body.includes('devDependencies'), '不得泄露 package.json 内容');
  }),
);

test(
  '请求体超限返回 413',
  withServer(
    async (base) => {
      const res = await req(base, 'POST', '/api/projects', { name: 'ok', note: 'x'.repeat(4096) });
      assert.equal(res.status, 413);
    },
    { maxBodyBytes: 1024 },
  ),
);

test(
  '/output 页面列出项目与统计',
  withServer(async (base) => {
    const { status, body } = await rawReq(base, 'GET', '/output/');
    assert.equal(status, 200);
    assert.match(body, /本地归档/);
    assert.match(body, /默认项目/);
    assert.match(body, /1 个项目/);
    for (const name of ['studio.db', 'studio.db-wal', 'studio.db-shm']) {
      const db = await rawReq(base, 'GET', '/output/' + name);
      assert.equal(db.status, 404);
    }
  }),
);

test(
  '参考图超过 14 张返回 400：不再静默截断，也不碰上游',
  withServer(async (base) => {
    // 参考图指向不可解析的域名：只要服务端先去取参考图，错误信息就会变成
    // 「参考图读取失败」；所以这个断言同时证明拒绝发生在读取参考图与调用上游之前。
    const refs = Array.from({ length: 15 }, () => ({ url: 'http://example.invalid/a.png' }));
    const res = await req(base, 'POST', '/api/projects/p1/generate', {
      protocol: 'sensenova',
      baseUrl: 'https://example.invalid/v1',
      apiKey: 'k',
      model: 'sensenova-u1.5-lite',
      prompt: 'x',
      refs,
      params: {},
    });
    assert.equal(res.status, 400);
    assert.match(res.json.error.message, /参考图最多 14 张/);

    // 归档里不能多出任何节点
    const tree = (await req(base, 'GET', '/api/projects/p1/tree')).json.tree;
    assert.equal(tree.length, 0);
  }),
);

test(
  '并发生成和保存不会覆盖或丢图，保留尺寸、用量和任务历史',
  withServer(async (base, outDir, t) => {
    const route = '/api/projects/p1';
    const key = 'test-only-canary-secret';
    const payload = { apiKey: key, model: 'test-model', protocol: 'sensenova', params: { api_key: key } };
    const { promise: ready, resolve: started } = Promise.withResolvers();
    const { promise: wait, resolve: resume } = Promise.withResolvers();
    let count = 0;
    t.mock.method(providers, 'generate', async ({ prompt }) => {
      if (++count === 2) started();
      await wait;
      return {
        images: [1, 2].map((n) => ({ buffer: Buffer.from(prompt + n), mimeType: 'image/png', size: '768x1024' })),
        usage: { total_tokens: 32 },
        upstream: { url: 'https://example.invalid/?token=' + key },
      };
    });
    const jobs = ['A', 'B'].map((prompt) => req(base, 'POST', route + '/generate', { ...payload, prompt }));
    try {
      await Promise.race([ready, ...jobs.map((job) => job.then((r) => assert.fail('生成意外返回 ' + r.status)))]);
      await req(base, 'POST', '/api/projects', { name: '另一个项目' });
      assert.equal((await req(base, 'DELETE', route)).status, 409);
      const running = await req(base, 'GET', route + '/tasks');
      assert.deepEqual(
        running.json.tasks.map((task) => task.status),
        ['running', 'running'],
      );
      const save = await req(base, 'POST', route + '/save', { imageBase64: PNG_B64, prompt: 'saved' });
      assert.equal(save.json.node.id, 'n1');
    } finally {
      resume();
    }
    for (const { json, status } of await Promise.all(jobs)) {
      assert.equal(status, 200);
      assert.equal(json.size, '768x1024');
      assert.equal(json.nodes.length, 2);
      for (const [idx, node] of json.nodes.entries()) {
        assert.equal(node.size, '768x1024');
        assert.equal(node.usage.total_tokens, 32);
        assert.equal(fs.readFileSync(path.join(outDir, 'projects', 'p1', node.file), 'utf8'), node.prompt + (idx + 1));
      }
    }
    const { tree } = (await req(base, 'GET', route + '/tree')).json;
    assert.deepEqual(
      tree.map((node) => node.id),
      ['n1', 'n2', 'n3', 'n4', 'n5'],
    );
    const { tasks } = (await req(base, 'GET', route + '/tasks')).json;
    assert.ok(tasks.every((task) => task.status === 'succeeded' && task.nodeIds.length === 2 && task.finishedAt));
    assert.equal(tasks.length, 2);
    assert.ok(!JSON.stringify(query(outDir, 'SELECT * FROM nodes')).includes(key));
    assert.ok(!JSON.stringify(query(outDir, 'SELECT * FROM generation_tasks')).includes(key));
  }),
);

test(
  '生成失败只记录状态码，模型参考图限制在解析图片前生效',
  withServer(async (base, outDir, t) => {
    const route = '/api/projects/p1';
    const key = 'test-only-canary-secret';
    const payload = { apiKey: key, protocol: 'sensenova', model: 'sensenova-u1.6-lite', prompt: 'test' };
    const mock = t.mock.method(providers, 'generate', async () => {
      throw Object.assign(new Error(key), { status: 429 });
    });
    const refs = Array.from({ length: 6 }, () => ({ nodeId: 'missing' }));
    const rejected = await req(base, 'POST', route + '/generate', { ...payload, refs });
    assert.match(rejected.json.error.message, /参考图最多 5 张/);
    assert.equal(mock.mock.callCount(), 0);
    const response = await req(base, 'POST', route + '/generate', payload);
    assert.equal(response.status, 429);
    const { tasks } = (await req(base, 'GET', route + '/tasks')).json;
    assert.equal(tasks.length, 1);
    assert.equal(tasks[0].status, 'failed');
    assert.equal(tasks[0].statusCode, 429);
    assert.deepEqual(tasks[0].nodeIds, []);
    assert.ok(!JSON.stringify(query(outDir, 'SELECT * FROM generation_tasks')).includes(key));
    assert.equal(query(outDir, 'SELECT * FROM nodes').length, 0);
  }),
);

test(
  '渠道配置乐观锁、严格字段与密钥隔离',
  withServer(async (base, out) => {
    const { builtInProtocols } = require('../shared/providers.mjs');
    const rows = Object.entries(builtInProtocols).map(([id, protocol]) => ({
      id,
      protocol,
      name: id,
      model: 'example',
      baseUrl: 'https://example.invalid/v1',
      disabled: false,
      customModels: [],
    }));
    const payload = { revision: 0, providers: rows };
    const write = (body) => req(base, 'PUT', '/api/providers', body);
    const secret = 'local-mock-credential';
    const invalid = async (patch) =>
      assert.equal((await write({ ...payload, providers: [{ ...rows[0], ...patch }, ...rows.slice(1)] })).status, 400);
    await invalid({ apiKey: secret });
    await invalid({ baseUrl: 'https://example.invalid/v1?key=' + secret });
    await invalid({ baseUrl: 'https://user:' + secret + '@example.invalid/' });
    await invalid({ protocol: 'openai-chat' });
    assert.equal((await write({ ...payload, providers: [] })).status, 400);
    assert.equal((await write(payload)).status, 200);
    assert.equal((await write(payload)).status, 409);
    assert.deepEqual((await req(base, 'GET', '/api/providers')).json, { revision: 1, providers: rows });
    assert.equal(query(out, 'select profiles from provider_settings')[0].profiles.includes(secret), false);
  }),
);

test(
  '模型列表只发 GET，丢弃非模型字段和上游错误内容',
  withServer(async (base) => {
    const calls = [];
    const server = http.createServer((r, res) => {
      calls.push([r.method, r.url, r.headers.authorization, r.headers['x-goog-api-key']]);
      if (r.url.startsWith('/err')) {
        res.writeHead(401);
        return res.end('private-upstream-diagnostic');
      }
      res.end(
        JSON.stringify({
          data: [{ id: 'model-a' }, { id: 'model-a' }, { id: 'model-b' }],
          models: [{ name: 'models/model-g' }],
        }),
      );
    });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    try {
      const ask = (protocol, path = '') =>
        req(base, 'POST', '/api/providers/models', {
          protocol,
          apiKey: 'demo-key',
          baseUrl: 'http://127.0.0.1:' + server.address().port + path,
        });
      assert.deepEqual((await ask('openai-images', '/v1/')).json.models, ['model-a', 'model-b']);
      assert.deepEqual((await ask('gemini-interactions')).json.models, ['model-g']);
      assert.deepEqual(calls, [
        ['GET', '/v1/models', 'Bearer demo-key', undefined],
        ['GET', '/v1beta/models', undefined, 'demo-key'],
      ]);
      assert.equal((await ask('sensenova')).status, 400);
      const error = await ask('openai-chat', '/err');
      assert.equal(error.status, 502);
      assert.doesNotMatch(error.text, /private-upstream-diagnostic/);
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }
  }),
);
