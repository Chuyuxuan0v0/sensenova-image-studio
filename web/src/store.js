import { create } from 'zustand';
import * as api from './api.js';
import { sanitizeParams, validSize, U16 } from './catalog.js';
import {
  settingsSlice,
  referenceLimit,
  selectedModel,
  channelOf,
  currentParams,
  resolveParams,
} from './features/settings/slice.js';
import { createPromptDraftIO, beginPromptSend, settlePromptFailure } from './features/prompt-draft.mjs';

const read = (key, fallback) => {
  try {
    const raw = localStorage.getItem(`studio.${key}`);
    return raw == null ? fallback : JSON.parse(raw);
  } catch {
    return fallback;
  }
};
const write = (key, value) => {
  try {
    localStorage.setItem(`studio.${key}`, JSON.stringify(value));
  } catch {
    /* 隐私模式下 localStorage 不可用，不致命 */
  }
};

const promptDraft = createPromptDraftIO({
  read,
  write,
  getWindow: () => (typeof window !== 'undefined' ? window : null),
  getDocument: () => (typeof document !== 'undefined' ? document : null),
});

const systemTheme = () =>
  typeof window !== 'undefined' && window.matchMedia?.('(prefers-color-scheme: light)').matches ? 'light' : 'dark';

function applyTheme(theme) {
  if (typeof document === 'undefined') return;
  document.documentElement.dataset.theme = theme;
}

let toastTimer = null;

/** 参考图还能再放几张（上限与上游单次请求一致） */
const refRoom = (state) => Math.max(0, referenceLimit(state) - state.refs.length);
const refLimitToast = (state) => `参考图最多 ${referenceLimit(state)} 张，先移除一张再加`;

export const useStore = create((set, get) => ({
  // ---- 持久化的偏好 ----
  theme: read('theme', systemTheme()),
  ...settingsSlice(set, get, read, write),
  projectId: read('projectId', null),

  // ---- 会话状态 ----
  projects: [],
  projectsError: null,
  tree: [],
  treeError: null,
  selectedId: null,
  inspectorOpen: false,
  prompt: promptDraft.load(),
  promptTouched: false,
  promptRevision: 0,
  refs: [], // [{ id, kind: 'node'|'upload'|'url', nodeId?, dataUrl?, url?, thumb }]
  running: false,
  pending: [], // [{ id, parentId, startedAt, count, prompt }]
  error: null,
  toast: null,
  paramsOpen: false,
  settingsOpen: false,
  lightbox: null, // { nodeId, compare }
  relayoutNonce: 0,
  focusNonce: 0,

  // ---- 主题 ----
  setTheme: (theme) => {
    applyTheme(theme);
    write('theme', theme);
    set({ theme });
  },
  toggleTheme: () => get().setTheme(get().theme === 'dark' ? 'light' : 'dark'),

  // ---- 提示条 ----
  setToast: (toast) => {
    set({ toast });
    if (toastTimer) clearTimeout(toastTimer);
    if (toast) toastTimer = setTimeout(() => set({ toast: null }), 3200);
  },
  setError: (error) => set({ error }),

  // ---- 面板 ----
  setParamsOpen: (paramsOpen) => set({ paramsOpen, settingsOpen: false }),

  openLightbox: (nodeId, compare = false) => set({ lightbox: { nodeId, compare } }),
  closeLightbox: () => set({ lightbox: null }),
  relayout: () => set((s) => ({ relayoutNonce: s.relayoutNonce + 1 })),
  focusPrompt: () => set((s) => ({ focusNonce: s.focusNonce + 1 })),

  // ---- 项目 ----
  loadProjects: async () => {
    try {
      const projects = await api.fetchProjects();
      const current = get().projectId;
      const next = projects.some((p) => p.id === current) ? current : projects[0]?.id || null;
      set({ projects, projectsError: null });
      if (next !== current) {
        set({ projectId: next });
        write('projectId', next);
      }
      return projects;
    } catch (e) {
      set({ projectsError: e.message });
      return [];
    }
  },

  selectProject: async (projectId) => {
    const s = get();
    if (!projectId || projectId === s.projectId) return;
    // 换项目 = 换一棵独立的时间树，参考图与选中节点都跟旧项目绑定，必须清掉
    set({
      projectId,
      tree: [],
      selectedId: null,
      inspectorOpen: false,
      error: null,
      refs: [],
      pending: [],
    });
    write('projectId', projectId);
    await get().loadTree();
    const p = get().projects.find((x) => x.id === projectId);
    get().setToast(`已切换到「${p?.name || projectId}」`);
  },

  createProject: async ({ name, note }) => {
    try {
      const project = await api.createProject({ name, note });
      set((s) => ({ projects: [...s.projects, project] }));
      await get().selectProject(project.id);
      get().setToast(`已创建项目「${project.name}」`);
      return project;
    } catch (e) {
      set({ error: `创建项目失败：${e.message}` });
      return null;
    }
  },

  renameProject: async (id, patch) => {
    try {
      const project = await api.updateProject(id, patch);
      set((s) => ({ projects: s.projects.map((p) => (p.id === id ? project : p)) }));
      get().setToast(`已更新项目「${project.name}」`);
      return project;
    } catch (e) {
      set({ error: `更新项目失败：${e.message}` });
      return null;
    }
  },

  deleteProject: async (id) => {
    try {
      await api.deleteProject(id);
      const wasCurrent = get().projectId === id;
      const projects = get().projects.filter((p) => p.id !== id);
      set({ projects });
      if (wasCurrent) {
        const next = projects[0];
        if (next) await get().selectProject(next.id);
        else set({ projectId: null, tree: [], selectedId: null, inspectorOpen: false });
      }
      get().setToast('项目已移入 output/.trash');
    } catch (e) {
      set({ error: `删除项目失败：${e.message}` });
    }
  },

  // ---- 时间树 ----
  loadTree: async () => {
    const projectId = get().projectId;
    if (!projectId) {
      set({ tree: [], treeError: null });
      return;
    }
    try {
      const tree = await api.fetchTree(projectId);
      if (get().projectId !== projectId) return; // 切换项目后丢弃旧响应
      set({ tree, treeError: null });
    } catch (e) {
      if (get().projectId !== projectId) return;
      set({ treeError: e.message });
    }
  },

  select: (selectedId) => set({ selectedId, inspectorOpen: Boolean(selectedId) }),
  closeInspector: () => set({ inspectorOpen: false }),

  deleteNode: async (node) => {
    try {
      const projectId = get().projectId;
      if (!projectId) return set({ error: '请先选择项目。' });
      await api.removeNode(projectId, node.id);
      if (get().selectedId === node.id) set({ selectedId: null, inspectorOpen: false });
      get().setToast(`已移除节点 ${node.id}`);
      await get().loadTree();
      await get().loadProjects();
    } catch (e) {
      set({ error: `删除失败：${e.message}` });
    }
  },

  // ---- 参考图 ----
  addRefFromNode: (node) => {
    const projectId = get().projectId;
    const src = api.nodeImage(projectId, node.id);
    if (get().refs.some((r) => r.kind === 'node' && r.nodeId === node.id)) {
      get().setToast(`节点 ${node.id} 已在参考图里`);
      return;
    }
    if (!refRoom(get())) {
      get().setToast(refLimitToast(get()));
      return;
    }
    set((s) => ({
      refs: [
        ...s.refs,
        {
          id: `ref-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          kind: 'node',
          nodeId: node.id,
          thumb: src,
        },
      ],
    }));
  },
  addRefFromUrl: (url) => {
    if (!url.trim()) return;
    if (!refRoom(get())) {
      get().setToast(refLimitToast(get()));
      return;
    }
    set((s) => ({
      refs: [
        ...s.refs,
        {
          id: `ref-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          kind: 'url',
          url: url.trim(),
          thumb: url.trim(),
        },
      ],
    }));
  },
  addRefFromFiles: (fileList) => {
    const files = Array.from(fileList || []).filter((f) => f.type.startsWith('image/'));
    if (!files.length) return;
    const room = refRoom(get());
    if (!room) {
      get().setToast(refLimitToast(get()));
      return;
    }
    // 超出上限的部分明确告知用户，不静默丢弃
    const accepted = files.slice(0, room);
    const dropped = files.length - accepted.length;
    accepted.forEach((file) => {
      const reader = new FileReader();
      reader.onload = () => {
        // 读文件是异步的：等回调时可能又加了别的图，这里再确认一次名额
        set((s) =>
          refRoom(s) > 0
            ? {
                refs: [
                  ...s.refs,
                  {
                    id: `ref-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                    kind: 'upload',
                    dataUrl: reader.result,
                    thumb: reader.result,
                    name: file.name,
                  },
                ],
              }
            : {},
        );
      };
      reader.readAsDataURL(file);
    });
    if (dropped) get().setToast(`参考图最多 ${referenceLimit(get())} 张，已忽略 ${dropped} 张`);
  },
  removeRef: (id) => set((s) => ({ refs: s.refs.filter((r) => r.id !== id) })),
  clearRefs: () => set({ refs: [] }),

  /** 以某个历史节点为参考开分支：参考图与 prompt 自动回填，新结果挂在该节点之下 */
  branchFrom: (node) => {
    const projectId = get().projectId;
    const src = api.nodeImage(projectId, node.id);
    const patch = {
      prompt: node.prompt || '',
      promptTouched: true,
      promptRevision: get().promptRevision + 1,
      refs: [{ id: `ref-${Date.now()}`, kind: 'node', nodeId: node.id, thumb: src }],
      selectedId: node.id,
      inspectorOpen: true,
      error: null,
    };
    get().restoreNode(node, false);
    set(patch);
    promptDraft.persist(patch.prompt, get().managed);
    get().setToast(`已基于节点 ${node.id} 开分支`);
    get().focusPrompt();
  },

  /** 复用节点的 prompt 与参数，做一次新的文生图 */
  reuse: (node) => {
    const patch = {
      prompt: node.prompt || '',
      promptTouched: true,
      promptRevision: get().promptRevision + 1,
      refs: [],
      error: null,
      selectedId: node.id,
      inspectorOpen: true,
    };
    const restored = get().restoreNode(node, true);
    set(patch);
    promptDraft.persist(patch.prompt, get().managed);
    get().setToast(restored ? '已复用提示词与参数' : '原渠道不可用，仅复用提示词');
    get().focusPrompt();
  },

  setPrompt: (prompt) => {
    set((st) => ({ prompt, promptTouched: true, promptRevision: st.promptRevision + 1 }));
    promptDraft.persist(prompt, get().managed);
  },

  // ---- 生成 ----
  run: async () => {
    const s = get();
    if (s.running) return;
    const channel = channelOf(s);
    if (!channel) return set({ error: '请先选择一个渠道。' });
    const cfg = s.channelConfigs[channel.id] || {};
    const modelId = selectedModel(s);
    const limit = referenceLimit(s);
    if (s.refs.length > limit) return set({ error: '当前模型最多支持 ' + limit + ' 张参考图，请移除多余图片。' });
    const baseUrl = (cfg.baseUrl || '').trim() || channel.baseUrl;

    if (!s.projectId) return set({ error: '请先在左上角选择或创建一个项目。' });
    if (!s.managed) {
      if (!cfg.apiKey?.trim()) {
        set({
          error: `还没有填写「${channel.name}」的 API Key。`,
          settingsOpen: true,
          settingsChannelId: channel.id,
          paramsOpen: false,
        });
        return;
      }
      if (!baseUrl) {
        set({
          error: `「${channel.name}」需要先填写 Base URL。`,
          settingsOpen: true,
          settingsChannelId: channel.id,
          paramsOpen: false,
        });
        return;
      }
    }
    const prompt = s.prompt.trim();
    if (!prompt) return set({ error: 'Prompt 不能为空。' });

    const protocol = channel.protocol;
    const params = sanitizeParams(protocol, resolveParams(protocol, modelId, currentParams(s)), modelId);
    if ((modelId === U16 || protocol === 'openai-images') && !validSize(params.size, protocol, modelId)) {
      return set({ error: '自定义尺寸不符合模型要求，请调整宽高。', paramsOpen: true });
    }
    const refsPayload = s.refs.map((r) =>
      r.kind === 'node' ? { nodeId: r.nodeId } : r.kind === 'upload' ? { dataUrl: r.dataUrl } : { url: r.url },
    );
    const parentId = s.refs.find((r) => r.kind === 'node')?.nodeId || null;
    const tempId = `pending-${Date.now()}`;
    const projectName = s.projects.find((p) => p.id === s.projectId)?.name;
    const rawPrompt = s.prompt;
    const sendRevision = s.promptRevision + 1;

    set({
      running: true,
      error: null,
      prompt: beginPromptSend(promptDraft, s.managed),
      promptTouched: true,
      promptRevision: sendRevision,
      pending: [...s.pending, { id: tempId, parentId, startedAt: Date.now(), count: params.n || 1, prompt }],
    });

    try {
      const res = await api.generate(s.projectId, {
        protocol,
        ...(s.managed ? {} : { baseUrl, apiKey: cfg.apiKey.trim() }),
        model: modelId,
        provider: channel.id,
        prompt,
        refs: refsPayload,
        params,
        parentId,
      });
      await api.cancelArchiveQueries(s.projectId);
      await get().loadTree();
      await get().loadProjects();
      set((st) => ({ pending: st.pending.filter((p) => p.id !== tempId) }));
      if (get().projectId === s.projectId) {
        set({ selectedId: res.nodes?.[0]?.id || null, inspectorOpen: true });
        get().setToast(`已归档 ${res.nodes.length} 个节点 · ${(res.elapsedMs / 1000).toFixed(1)}s`);
      } else {
        get().setToast(`已归档到「${projectName || s.projectId}」`);
      }
    } catch (e) {
      set((st) => {
        const restored = settlePromptFailure(
          promptDraft,
          st.prompt,
          rawPrompt,
          st.managed,
          st.promptRevision,
          sendRevision,
        );
        return {
          pending: st.pending.filter((p) => p.id !== tempId),
          error: formatError(e),
          prompt: restored,
          ...(restored !== st.prompt ? { promptRevision: st.promptRevision + 1 } : {}),
        };
      });
    } finally {
      set({ running: false });
    }
  },
}));

function formatError(e) {
  let msg = e?.message || String(e);
  if (e?.upstream?.status === 401 || e?.status === 401) msg = `API Key 无效或已过期（401）：${msg}`;
  else if (e?.upstream?.status === 429) msg = `上游限流或额度不足（429）：${msg}`;
  if (e instanceof TypeError && /Failed to fetch|NetworkError/i.test(msg)) {
    msg = '连不上本地服务，确认 npm start 正在运行后重试。';
  }
  return msg;
}

/** 启动：应用主题 + 拉项目与树 */
let boot;
export function bootstrap() {
  return (boot ??= initialize());
}
async function initialize() {
  applyTheme(useStore.getState().theme);
  await Promise.all([useStore.getState().loadProviders(), useStore.getState().loadProjects()]);
  await useStore.getState().loadTree();
}
