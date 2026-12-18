// Optional live smoke test. Uses a disposable archive and two real generations.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { once } = require('node:events');
const assert = require('node:assert/strict');

async function readKey() {
  if (process.env.SENSENOVA_API_KEY) return process.env.SENSENOVA_API_KEY.trim();
  if (!process.stdin.isTTY) throw new Error('需要 SENSENOVA_API_KEY');
  process.stdin.setRawMode(true);
  process.stdin.resume();
  console.log('请输入临时 Key（隐藏输入），按回车开始');
  try {
    let key = '';
    while (true) {
      const [chunk] = await once(process.stdin, 'data');
      if (chunk.includes(3)) throw new Error('已取消');
      key += chunk.toString();
      if (/[\r\n]/.test(key)) return key.trim();
    }
  } finally {
    process.stdin.setRawMode(false);
    process.stdin.pause();
  }
}
async function check() {
  const apiKey = await readKey();
  if (!apiKey) throw new Error('未输入 Key');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-live-'));
  process.env.SENSENOVA_OUT_DIR = dir;
  const server = require('../serve').createServer();
  try {
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const root = 'http://127.0.0.1:' + server.address().port + '/api/projects/p1/';
    let parent;
    for (const mode of ['generate', 'edit']) {
      const result = await fetch(root + 'generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          apiKey,
          provider: 'sensenova',
          protocol: 'sensenova',
          baseUrl: 'https://token.sensenova.cn/v1',
          model: 'sensenova-u1.6-lite',
          prompt: parent ? '将陶瓷杯改为蓝色，保留白色背景和其他细节。' : '白色背景上一个红色陶瓷杯，简约静物摄影。',
          refs: parent ? [{ nodeId: parent }] : [],
          params: {
            n: 1,
            size: parent ? 'auto' : '2048x2048',
            self_correction: true,
            prompt_extend: true,
            watermark: true,
            output_format: 'png',
            response_format: parent ? 'b64_json' : 'url',
          },
        }),
      });
      const data = await result.json();
      if (!result.ok) {
        const code = data.error?.upstream?.status;
        const msg = String(data.error?.message || '')
          .replaceAll(apiKey, '[redacted]')
          .replace(/https?:\/\/\S+/g, '[url]')
          .slice(0, 180);
        console.error(mode, result.status, code || '', msg);
        process.exitCode = 1;
        break;
      }
      const [node] = data.nodes;
      assert.equal(node.mode, mode);
      assert.equal(node.parentId, parent || null);
      const image = Buffer.from(await (await fetch(root + 'image/' + node.id)).arrayBuffer());
      assert.equal(image.subarray(1, 4).toString(), 'PNG');
      console.log(
        mode,
        result.status,
        node.id,
        node.parentId,
        image.readUInt32BE(16),
        image.readUInt32BE(20),
        image.length,
        'bytes',
        node.usage?.total_tokens,
        'tokens',
      );
      parent = node.id;
    }
    const tasks = await (await fetch(root + 'tasks')).json();
    console.log(
      'tasks',
      tasks.tasks.map((t) => t.status),
    );
    for (const f of fs.readdirSync(dir).filter((n) => n.startsWith('studio.db'))) {
      assert.ok(!fs.readFileSync(path.join(dir, f)).includes(apiKey), '凭据落盘');
    }
  } finally {
    await new Promise((resolve) => server.close(resolve));
    if (path.dirname(dir) === path.resolve(os.tmpdir()) && path.basename(dir).startsWith('studio-live-'))
      fs.rmSync(dir, { recursive: true, force: true });
  }
}
check().catch((err) => {
  console.error(err.message);
  process.exitCode = 1;
});
