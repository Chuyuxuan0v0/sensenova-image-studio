/**
 * api.js — 本地服务接口封装
 * 生成请求统一走 /api/projects/<pid>/generate，由服务端发往各家上游并直接归档。
 */

export const nodeImage = (projectId, id) => `/api/projects/${projectId}/image/${id}`;

async function readJson(res) {
  const text = await res.text();
  try {
    return { json: JSON.parse(text), text };
  } catch {
    return { json: null, text };
  }
}

async function jsonOrThrow(res) {
  const { json, text } = await readJson(res);
  if (!res.ok) {
    const err = new Error(
      json?.error?.message ||
        (typeof json?.error === 'string' ? json.error : null) ||
        json?.message ||
        `HTTP ${res.status}`,
    );
    err.status = res.status;
    err.detail = json?.error?.detail || '';
    err.upstream = json?.error?.upstream || null;
    throw err;
  }
  return json ?? {};
}

const jsonBody = (body, method = 'POST') => ({
  method,
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(body),
});

export async function fetchHealth() {
  return jsonOrThrow(await fetch('/api/health'));
}

export async function fetchProjects() {
  const data = await jsonOrThrow(await fetch('/api/projects'));
  return data.projects || [];
}

export async function createProject(payload) {
  const data = await jsonOrThrow(await fetch('/api/projects', jsonBody(payload)));
  return data.project;
}

export async function updateProject(id, patch) {
  const data = await jsonOrThrow(await fetch(`/api/projects/${id}`, jsonBody(patch, 'PATCH')));
  return data.project;
}

export async function deleteProject(id) {
  return jsonOrThrow(await fetch(`/api/projects/${id}`, { method: 'DELETE' }));
}

export async function fetchTree(projectId) {
  const data = await jsonOrThrow(await fetch(`/api/projects/${projectId}/tree`));
  return data.tree || [];
}

export async function removeNode(projectId, id) {
  await jsonOrThrow(await fetch(`/api/projects/${projectId}/node/${id}`, { method: 'DELETE' }));
}

/**
 * 生成并归档。
 * payload: { protocol, baseUrl, apiKey, model, provider, prompt, refs, params, parentId }
 * 返回: { nodes, text, revisedPrompt, usage, elapsedMs }
 */
export async function generate(projectId, payload) {
  const res = await fetch(`/api/projects/${projectId}/generate`, jsonBody(payload));
  return jsonOrThrow(res);
}
