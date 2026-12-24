'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const providers = require('../lib/providers');
const { createServer } = require('../serve');

const TINY_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
  'base64',
);

const PROVIDER = {
  id: 'managed-newapi',
  name: '企业 NewAPI',
  protocol: 'openai-images',
  baseUrl: '',
  disabled: false,
  customModels: ['sensenova-u1.6-lite'],
  model: 'sensenova-u1.6-lite',
};

async function startFakeUpstream() {
  const seen = [];
  const srv = http.createServer((req, res) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      seen.push({
        method: req.method,
        url: req.url,
        auth: req.headers.authorization || '',
        body: Buffer.concat(chunks).toString('utf8'),
      });
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ data: [{ b64_json: TINY_PNG.toString('base64') }] }));
    });
  });
  await new Promise((resolve) => srv.listen(0, '127.0.0.1', resolve));
  const { port } = srv.address();
  return {
    baseUrl: `http://127.0.0.1:${port}/v1`,
    seen,
    close: () => new Promise((resolve) => srv.close(resolve)),
  };
}

async function withServer(options, fn) {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sensenova-managed-'));
  const server = createServer({ outDir: tmpDir, ...options });
  try {
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const base = `http://127.0.0.1:${server.address().port}`;
    await fn(base, tmpDir, server);
  } finally {
    await new Promise((resolve) => {
      server.close(resolve);
      server.closeAllConnections?.();
    });
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

test('managed mode: accessToken auth, managed providers, resolveAuth injection, and server.generate()', async () => {
  const upstream = await startFakeUpstream();
  const token = 'test-access-token-123456';
  try {
    await withServer(
      {
        accessToken: token,
        managedProviders: async () => ({ revision: 1, providers: [PROVIDER] }),
        resolveAuth: async () => ({
          baseUrl: upstream.baseUrl,
          apiKey: 'sk-managed-secret-key',
          protocol: 'openai-images',
        }),
      },
      async (base, _tmpDir, server) => {
        // 1. Reject unauthenticated /api calls
        const unauth = await fetch(`${base}/api/providers`);
        assert.equal(unauth.status, 401);

        // 2. ?token= boot serves the app directly (no 302) and sets a fallback cookie
        const boot = await fetch(`${base}/?token=${token}&theme=dark`);
        assert.equal(boot.status, 200);
        assert.equal(boot.headers.get('location'), null);
        const cookie = boot.headers.get('set-cookie') || '';
        assert.match(cookie, /studio_token=/);
        assert.match(cookie, /HttpOnly/i);
        await boot.text();

        // 3. Legacy /v1/* proxy is disabled in managed/auth mode
        for (const headers of [{}, { 'X-Studio-Token': token }]) {
          const v1 = await fetch(`${base}/v1/models`, { headers });
          assert.equal(v1.status, 404);
          assert.deepEqual(await v1.json(), { error: 'not found' });
        }

        // 4. Authenticated /api/providers returns managed: true; PUT is rejected
        const provRes = await fetch(`${base}/api/providers`, { headers: { 'X-Studio-Token': token } });
        assert.equal(provRes.status, 200);
        const provJson = await provRes.json();
        assert.equal(provJson.managed, true);
        assert.equal(provJson.providers[0].id, 'managed-newapi');

        const putRes = await fetch(`${base}/api/providers`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json', 'X-Studio-Token': token },
          body: JSON.stringify({ revision: 1, providers: provJson.providers }),
        });
        assert.equal(putRes.status, 403);

        // 5. Generate without client apiKey/baseUrl injects credentials server-side
        const genRes = await fetch(`${base}/api/projects/p1/generate`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Studio-Token': token },
          body: JSON.stringify({
            protocol: 'openai-images',
            provider: 'managed-newapi',
            model: 'sensenova-u1.6-lite',
            prompt: 'a minimalist product photo',
            params: { size: '1024x1024' },
          }),
        });
        assert.equal(genRes.status, 200);
        const genJson = await genRes.json();
        assert.equal(genJson.nodes.length, 1);
        assert.equal(upstream.seen.length, 1);
        assert.equal(upstream.seen[0].auth, 'Bearer sk-managed-secret-key');

        // 6. Programmatic server.generate() works for Agent Tools
        const toolRes = await server.generate('p1', {
          protocol: 'openai-images',
          provider: 'managed-newapi',
          model: 'sensenova-u1.6-lite',
          prompt: 'agent generated image',
          params: { size: '1024x1024' },
        });
        assert.equal(toolRes.nodes.length, 1);
        assert.equal(server.archive.tree('p1').length, 2);
      },
    );
  } finally {
    await upstream.close();
  }
});

test('accessToken auth accepts header, cookie and GET ?token=, rejects malformed cookie safely', async () => {
  const token = 'test-access-token-123456';
  await withServer(
    { accessToken: token, managedProviders: async () => ({ revision: 1, providers: [PROVIDER] }) },
    async (base) => {
      // Header token
      let res = await fetch(`${base}/api/projects`, { headers: { 'X-Studio-Token': token } });
      assert.equal(res.status, 200);

      // Cookie token
      res = await fetch(`${base}/api/projects`, {
        headers: { Cookie: `studio_token=${encodeURIComponent(token)}` },
      });
      assert.equal(res.status, 200);

      // Malformed cookie encoding must not crash the server
      res = await fetch(`${base}/api/projects`, { headers: { Cookie: 'studio_token=%E0%A4%A' } });
      assert.equal(res.status, 401);
      assert.deepEqual(await res.json(), { error: 'unauthorized' });

      // Invalid header token
      res = await fetch(`${base}/api/projects`, { headers: { 'X-Studio-Token': 'wrong-token' } });
      assert.equal(res.status, 401);

      // GET query token is accepted
      res = await fetch(`${base}/api/projects?token=${encodeURIComponent(token)}`);
      assert.equal(res.status, 200);

      // Query token is only for GET; POST must still require header/cookie
      res = await fetch(`${base}/api/projects?token=${encodeURIComponent(token)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: '不应创建' }),
      });
      assert.equal(res.status, 401);

      // Save an image and verify image auth
      const saved = await fetch(`${base}/api/projects/p1/save`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Studio-Token': token },
        body: JSON.stringify({ imageBase64: TINY_PNG.toString('base64'), prompt: 'picture' }),
      });
      assert.equal(saved.status, 200);
      const { node } = await saved.json();

      res = await fetch(`${base}/api/projects/p1/image/${node.id}`);
      assert.equal(res.status, 401);

      const img = await fetch(`${base}/api/projects/p1/image/${node.id}?token=${encodeURIComponent(token)}`);
      assert.equal(img.status, 200);
      assert.ok(Buffer.from(await img.arrayBuffer()).equals(TINY_PNG));

      res = await fetch(`${base}/api/projects/p1/image/${node.id}?token=wrong-token`);
      assert.equal(res.status, 401);
    },
  );
});

test('managed providers reject extra secret fields and disable /v1 without accessToken', async () => {
  const secret = 'sk-should-not-leak-123';
  await withServer(
    {
      managedProviders: async () => ({
        revision: 1,
        providers: [{ ...PROVIDER, apiKey: secret }],
      }),
    },
    async (base) => {
      const res = await fetch(`${base}/api/providers`);
      assert.equal(res.status, 500);
      const text = await res.text();
      assert.ok(!text.includes(secret));
      assert.ok(!text.includes('apiKey'));

      const v1 = await fetch(`${base}/v1/models`);
      assert.equal(v1.status, 404);
      assert.deepEqual(await v1.json(), { error: 'not found' });
    },
  );
});

test('standalone provider settings reject managed snapshot fields and managed-* ids', async () => {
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
  await withServer({}, async (base) => {
    const put = (body) =>
      fetch(`${base}/api/providers`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
    const managedRow = {
      id: 'managed-host',
      name: '托管渠道',
      protocol: 'openai-images',
      baseUrl: '',
      disabled: false,
      customModels: [],
      model: 'example',
    };
    assert.equal((await put({ revision: 0, providers: [...rows, managedRow] })).status, 400);
    assert.equal((await put({ revision: 0, providers: rows, managed: true })).status, 400);
    assert.equal((await put({ revision: 0, providers: rows })).status, 200);
  });
});

test('performGenerate redacts apiKey from result text and error responses', async (t) => {
  const secret = 'sk-redact-secret-999';
  let mode = 'ok';
  t.mock.method(providers, 'generate', async () => {
    if (mode === 'error') {
      throw Object.assign(new Error('upstream said ' + secret), {
        status: 502,
        detail: 'detail ' + secret,
      });
    }
    return {
      images: [{ buffer: TINY_PNG, mimeType: 'image/png' }],
      text: 'echo ' + secret,
      revisedPrompt: 'revised ' + secret,
    };
  });
  await withServer(
    {
      managedProviders: async () => ({ revision: 1, providers: [PROVIDER] }),
      resolveAuth: async () => ({
        baseUrl: 'https://example.invalid/v1',
        apiKey: secret,
        protocol: 'openai-images',
      }),
    },
    async (base, _tmpDir, server) => {
      const gen = (prompt) =>
        fetch(`${base}/api/projects/p1/generate`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            protocol: 'openai-images',
            provider: PROVIDER.id,
            model: PROVIDER.model,
            prompt,
            params: { size: '1024x1024' },
          }),
        });

      const ok = await gen('ok');
      assert.equal(ok.status, 200);
      const okJson = await ok.json();
      assert.equal(okJson.text, 'echo [redacted]');
      assert.equal(okJson.revisedPrompt, 'revised [redacted]');
      assert.ok(!JSON.stringify(okJson).includes(secret));

      const tree = await fetch(`${base}/api/projects/p1/tree`);
      assert.equal(tree.status, 200);
      assert.ok(!(await tree.text()).includes(secret));

      mode = 'error';
      const failed = await gen('fail');
      assert.equal(failed.status, 502);
      const failedText = await failed.text();
      assert.ok(!failedText.includes(secret));
      assert.match(failedText, /\[redacted\]/);

      await assert.rejects(
        () =>
          server.generate('p1', {
            protocol: 'openai-images',
            provider: PROVIDER.id,
            model: PROVIDER.model,
            prompt: 'fail-again',
          }),
        (err) => {
          assert.ok(!err.message.includes(secret));
          assert.match(err.message, /\[redacted\]/);
          assert.ok(!err.detail.includes(secret));
          assert.match(err.detail, /\[redacted\]/);
          return true;
        },
      );
    },
  );
});

test('server.generate() in-flight finishes before archive closes on shutdown', async (t) => {
  const { promise: gate, resolve: release } = Promise.withResolvers();
  const { promise: started, resolve: entered } = Promise.withResolvers();
  t.mock.method(providers, 'generate', async () => {
    entered();
    await gate;
    return { images: [{ buffer: TINY_PNG, mimeType: 'image/png' }], text: '', revisedPrompt: '' };
  });
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sensenova-shutdown-'));
  const server = createServer({
    outDir: tmpDir,
    managedProviders: async () => ({ revision: 1, providers: [PROVIDER] }),
    resolveAuth: async () => ({
      baseUrl: 'https://example.invalid/v1',
      apiKey: 'sk-inflight-secret',
      protocol: 'openai-images',
    }),
  });
  let serverClosed = false;
  try {
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const pending = server.generate('p1', {
      protocol: 'openai-images',
      provider: PROVIDER.id,
      model: PROVIDER.model,
      prompt: 'slow',
    });
    await started;
    let closeDone = false;
    const closed = new Promise((resolve) =>
      server.close((err) => {
        closeDone = true;
        serverClosed = true;
        resolve(err);
      }),
    );
    await new Promise((resolve) => setTimeout(resolve, 25));
    assert.equal(closeDone, false);
    release();
    const result = await pending;
    assert.equal(result.nodes.length, 1);
    assert.equal(await closed, undefined);
    assert.equal(closeDone, true);
    assert.ok(fs.existsSync(path.join(tmpDir, 'projects', 'p1', result.nodes[0].file)));
  } finally {
    release();
    if (!serverClosed) {
      await new Promise((resolve) => {
        try {
          server.close(resolve);
        } catch {
          resolve();
        }
      });
    }
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
