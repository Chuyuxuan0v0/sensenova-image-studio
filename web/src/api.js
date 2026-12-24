import { QueryClient } from '@tanstack/react-query';
const cache = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 0, gcTime: 30000 } } });

// 托管/鉴权模式下，宿主以 ?token=... 打开页面；只在内存保留，并立刻从地址栏抹掉。
let studioToken = '';
if (typeof window !== 'undefined') {
  const url = new URL(window.location.href);
  const token = url.searchParams.get('token');
  if (token) {
    studioToken = token;
    url.searchParams.delete('token');
    try {
      window.history.replaceState(window.history.state, '', url.pathname + url.search + url.hash);
    } catch {
      /* 某些嵌入环境不允许改写地址栏，忽略即可 */
    }
  }
}

export function withStudioToken(path) {
  if (!path || !studioToken) return path;
  const sep = path.includes('?') ? '&' : '?';
  return `${path}${sep}token=${encodeURIComponent(studioToken)}`;
}

function authFetch(path, init = {}) {
  if (!studioToken) return fetch(path, init);
  const headers = new Headers(init.headers || {});
  if (!headers.has('X-Studio-Token')) headers.set('X-Studio-Token', studioToken);
  return fetch(path, { ...init, headers });
}

async function query(path) {
  return cache.fetchQuery({
    queryKey: [path],
    queryFn: async ({ signal }) => jsonOrThrow(await authFetch(path, { signal })),
  });
}
export function cancelArchiveQueries(projectId) {
  return Promise.all(
    ['/api/projects', '/api/projects/' + projectId + '/tree'].map((path) => cache.cancelQueries({ queryKey: [path] })),
  );
}
export async function fetchProviderModels(data) {
  const response = await jsonOrThrow(await authFetch('/api/providers/models', jsonBody(data)));
  return response.models;
}
export const fetchProviders = () => query('/api/providers');
export const putProviders = (providers, revision) =>
  authFetch('/api/providers', jsonBody({ providers, revision }, 'PUT')).then(jsonOrThrow);
export const fetchTasks = async (id) => (await query('/api/projects/' + id + '/tasks')).tasks;

/**
 * api.js — 本地服务接口封装
 * 生成请求统一走 /api/projects/<pid>/generate，由服务端发往各家上游并直接归档。
 */

export const nodeImage = (projectId, id) =>
  `/api/projects/${projectId}/image/${id}${studioToken ? `?token=${encodeURIComponent(studioToken)}` : ''}`;

async function readJson(res) {
  const text = await res.text();
  try {
    return { json: JSON.parse(text), text };
  } catch {
    return { json: null, text };
  }
}

async function jsonOrThrow(res) {
  const { json } = await readJson(res);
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
  return jsonOrThrow(await authFetch('/api/health'));
}

export async function fetchProjects() {
  const data = await query('/api/projects');
  return data.projects || [];
}

export async function createProject(payload) {
  const data = await jsonOrThrow(await authFetch('/api/projects', jsonBody(payload)));
  return data.project;
}

export async function updateProject(id, patch) {
  const data = await jsonOrThrow(await authFetch(`/api/projects/${id}`, jsonBody(patch, 'PATCH')));
  return data.project;
}

export async function deleteProject(id) {
  return jsonOrThrow(await authFetch(`/api/projects/${id}`, { method: 'DELETE' }));
}

export async function fetchTree(projectId) {
  const data = await query(`/api/projects/${projectId}/tree`);
  return data.tree || [];
}

export async function removeNode(projectId, id) {
  await jsonOrThrow(await authFetch(`/api/projects/${projectId}/node/${id}`, { method: 'DELETE' }));
}

/**
 * 生成并归档。
 * payload: { protocol, baseUrl, apiKey, model, provider, prompt, refs, params, parentId }
 * 返回: { nodes, text, revisedPrompt, usage, elapsedMs }
 */
export async function generate(projectId, payload) {
  const res = await authFetch(`/api/projects/${projectId}/generate`, jsonBody(payload));
  return jsonOrThrow(res);
}
