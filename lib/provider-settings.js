'use strict';
const { savedSnapshot, profiles, discovery, modelName } = require('../shared/providers.mjs');

async function discoverModels({ protocol, apiKey, baseUrl }) {
  const google = protocol.startsWith('gemini-');
  const root = baseUrl.replace(/\/+$/, '');
  const suffix = google && !root.endsWith('/v1beta') ? '/v1beta/models' : '/models';
  const result = await fetch(root + suffix, {
    headers: google ? { 'x-goog-api-key': apiKey } : { Authorization: 'Bearer ' + apiKey },
    redirect: 'error',
    signal: AbortSignal.timeout(12000),
  });
  if (!result.ok) {
    await result.body?.cancel();
    throw new Error('模型列表请求返回 HTTP ' + result.status);
  }
  const data = await result.json();
  const list = google ? data.models : data.data;
  if (!Array.isArray(list)) return null;
  return [
    ...new Set(
      list
        .map((item) => (google ? item?.name?.replace(/^models\//, '') : item?.id))
        .filter((id) => modelName.safeParse(id).success && !id.includes(apiKey)),
    ),
  ].slice(0, 500);
}

function registerSettings(app, db, options = {}) {
  const managedProviders = typeof options.managedProviders === 'function' ? options.managedProviders : null;
  db.exec(`CREATE TABLE IF NOT EXISTS provider_settings (
    id INTEGER PRIMARY KEY CHECK(id=1), revision INTEGER NOT NULL, profiles TEXT NOT NULL
  );
  INSERT OR IGNORE INTO provider_settings VALUES(1,0,'[]')`);
  app.get('/api/providers', async () => {
    if (managedProviders) {
      const snapshot = await managedProviders();
      let providers;
      try {
        providers = profiles.parse(Array.isArray(snapshot?.providers) ? snapshot.providers : []);
      } catch {
        const err = new Error('企业渠道配置无效');
        err.statusCode = 500;
        throw err;
      }
      return {
        revision: Number.isInteger(snapshot?.revision) ? snapshot.revision : 1,
        providers,
        managed: true,
      };
    }
    const row = db.prepare('SELECT revision,profiles FROM provider_settings WHERE id=1').get();
    return { revision: row.revision, providers: JSON.parse(row.profiles) };
  });
  app.put('/api/providers', { bodyLimit: 8 * 1024 * 1024 }, async (req, reply) => {
    if (managedProviders) return reply.code(403).send({ error: '当前渠道由企业统一托管，无需手动配置' });
    const input = savedSnapshot.safeParse(req.body);
    if (!input.success) return reply.code(400).send({ error: '供应商配置无效，不能包含密钥或额外字段' });
    const { providers, revision } = input.data;
    const result = db
      .prepare('UPDATE provider_settings SET profiles=?,revision=revision+1 WHERE id=1 AND revision=?')
      .run(JSON.stringify(providers), revision);
    if (!result.changes) return reply.code(409).send({ error: '配置已在其他页面更改，请刷新后再编辑' });
    return { revision: revision + 1 };
  });
  app.post('/api/providers/models', { bodyLimit: 16384 }, async (req, reply) => {
    if (managedProviders) return reply.code(403).send({ error: '当前渠道由企业统一托管，模型列表自动同步' });
    const parsed = discovery.safeParse(req.body);
    if (!parsed.success) return reply.code(400).send({ error: '请检查协议、地址和 API Key' });
    try {
      const models = await discoverModels(parsed.data);
      if (!models) return reply.code(502).send({ error: '该接口未返回兼容的模型列表' });
      return { models };
    } catch (error) {
      const message = /^模型列表请求返回 HTTP \d+$/.test(error.message)
        ? error.message
        : '获取模型失败，请检查连接和接口地址';
      return reply.code(502).send({ error: message });
    }
  });
}

module.exports = { registerSettings };
