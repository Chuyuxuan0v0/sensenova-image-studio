import { create } from 'zustand';
import {
  MODEL,
  DEFAULT_BASE,
  fetchTree,
  saveNode,
  removeNode,
  requestImage,
  fetchProjects,
  createProject as apiCreateProject,
  updateProject as apiUpdateProject,
  deleteProject as apiDeleteProject,
  nodeImage,
} from './api.js';

// SenseNova 的图片编辑接口要求 image_url 是公网 http(s) URL 或 data URL。
// 本地归档节点走的是 /api/image/<id> 这种相对地址，上游无法访问也会校验失败，
// 所以发送前要先把非 http / 非 data 的地址转成 data URL。
async function toDataUrl(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`参考图读取失败：${url} (HTTP ${res.status})`);
  const blob = await res.blob();
  return await new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(new Error(`参考图编码失败：${url}`));
    reader.readAsDataURL(blob);
  });
}

const read = (key, fallback) => {
  try {
    const raw = localStorage.getItem(key);
    return raw == null ? fallback : JSON.parse(raw);
  } catch {
    return fallback;
  }
};
const write = (key, value) => {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* localStorage unavailable - non-fatal */
  }
};

const CONFIG_KEYS = [
  'apiKey',
  'baseUrl',
  'size',
  'outputFormat',
  'responseFormat',
  'watermark',
  'promptExtend',
];

export const useStore = create((set, get) => {
  const persist = () => {
    const s = get();
    CONFIG_KEYS.forEach((k) => write(`sn.${k}`, s[k]));
  };

  return {
    // ---- persisted config ----
    apiKey: read('sn.apiKey', ''),
    baseUrl: read('sn.baseUrl', DEFAULT_BASE),
    size: read('sn.size', 'auto'),
    outputFormat: read('sn.outputFormat', 'png'),
    responseFormat: read('sn.responseFormat', 'b64_json'),
    watermark: read('sn.watermark', true),
    promptExtend: read('sn.promptExtend', true),

    // ---- session state ----
    projectId: read('sn.projectId', null),
    projects: [],
    projectsError: null,
    mode: 'generate', // 'generate' | 'edit'
    prompt: '',
    images: [], // edit refs: [{ image_url, thumb, sourceNodeId? }]
    tree: [],
    treeError: null,
    selectedId: null,
    running: false,
    error: null,
    result: null, // { src, nodeId, mode, params, prompt, elapsedMs }
    toast: null,

    setConfig: (patch) => {
      set(patch);
      persist();
    },
    setMode: (mode) => set({ mode }),
    setPrompt: (prompt) => set({ prompt }),
    setError: (error) => set({ error }),
    setToast: (toast) => set({ toast }),
    select: (selectedId) => set({ selectedId }),

    // ---- 项目 ----
    loadProjects: async () => {
      try {
        const projects = await fetchProjects();
        const current = get().projectId;
        const next = projects.some((p) => p.id === current) ? current : projects[0]?.id || null;
        set({ projects, projectsError: null });
        if (next !== current) {
          set({ projectId: next });
          write('sn.projectId', next);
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
      // 换项目 = 换一棵独立的时间树；参考图/选中节点都与旧项目绑定，必须清掉
      set({
        projectId,
        tree: [],
        selectedId: null,
        result: null,
        error: null,
        images: [],
        mode: 'generate',
        prompt: '',
      });
      write('sn.projectId', projectId);
      await get().loadTree();
      const p = get().projects.find((x) => x.id === projectId);
      set({ toast: `已切换到「${p?.name || projectId}」` });
    },

    createProject: async ({ name, note }) => {
      try {
        const project = await apiCreateProject({ name, note });
        set((s) => ({ projects: [...s.projects, project] }));
        await get().selectProject(project.id);
        set({ toast: `已创建项目「${project.name}」` });
        return project;
      } catch (e) {
        set({ error: `创建项目失败：${e.message}` });
        return null;
      }
    },

    renameProject: async (id, patch) => {
      try {
        const project = await apiUpdateProject(id, patch);
        set((s) => ({ projects: s.projects.map((p) => (p.id === id ? project : p)) }));
        set({ toast: `已更新项目「${project.name}」` });
        return project;
      } catch (e) {
        set({ error: `更新项目失败：${e.message}` });
        return null;
      }
    },

    deleteProject: async (id) => {
      try {
        await apiDeleteProject(id);
        const wasCurrent = get().projectId === id;
        const projects = get().projects.filter((p) => p.id !== id);
        set({ projects });
        if (wasCurrent) {
          const next = projects[0];
          if (next) await get().selectProject(next.id);
          else set({ projectId: null, tree: [], selectedId: null, result: null });
        }
        set({ toast: '项目已移入 output/.trash' });
      } catch (e) {
        set({ error: `删除项目失败：${e.message}` });
      }
    },

    addImage: (img) => set((s) => ({ images: [...s.images, img] })),
    removeImage: (i) => set((s) => ({ images: s.images.filter((_, idx) => idx !== i) })),
    clearImages: () => set({ images: [] }),

    loadTree: async () => {
      const projectId = get().projectId;
      if (!projectId) {
        set({ tree: [], treeError: null });
        return;
      }
      try {
        const tree = await fetchTree(projectId);
        if (get().projectId !== projectId) return; // 切换项目后丢弃旧响应
        set({ tree, treeError: null });
      } catch (e) {
        if (get().projectId !== projectId) return;
        set({ treeError: e.message });
      }
    },

    /** 以某个历史节点为参考开分支：切到编辑模式 */
    branchFromNode: (node) => {
      const projectId = get().projectId;
      const src = nodeImage(projectId, node.id);
      set({
        mode: 'edit',
        prompt: node.prompt || '',
        images: [{ image_url: src, thumb: src, sourceNodeId: node.id }],
        size: node.params?.size || 'auto',
        outputFormat: node.params?.output_format || 'png',
        responseFormat: node.params?.response_format || get().responseFormat,
        watermark: node.params?.watermark ?? get().watermark,
        promptExtend: node.params?.prompt_extend ?? get().promptExtend,
        selectedId: node.id,
        error: null,
        toast: `已在节点 ${node.id} 上分支编辑`,
      });
    },

    /** 复用节点的 prompt 与参数，做一次新的文生图 */
    reuseNode: (node) =>
      set({
        mode: 'generate',
        prompt: node.prompt || '',
        size: node.params?.size || 'auto',
        outputFormat: node.params?.output_format || 'png',
        responseFormat: node.params?.response_format || get().responseFormat,
        watermark: node.params?.watermark ?? get().watermark,
        promptExtend: node.params?.prompt_extend ?? get().promptExtend,
        selectedId: node.id,
        error: null,
        toast: `已复用节点 ${node.id} 的参数`,
      }),

    deleteNode: async (node) => {
      try {
        const projectId = get().projectId;
        if (!projectId) return set({ error: '请先选择项目。' });
        await removeNode(projectId, node.id);
        set({ toast: `已移除节点 ${node.id}` });
        await get().loadTree();
        await get().loadProjects();
      } catch (e) {
        set({ error: `删除失败：${e.message}` });
      }
    },

    run: async () => {
      const s = get();
      if (!s.projectId) return set({ error: '请先在顶栏选择或创建一个项目。' });
      if (!s.apiKey.trim()) return set({ error: '请先填写 API Key。' });
      const prompt = s.prompt.trim();
      if (!prompt) return set({ error: s.mode === 'edit' ? '编辑指令不能为空。' : 'Prompt 不能为空。' });
      if (s.mode === 'edit' && s.images.length === 0)
        return set({ error: '图片编辑至少需要一张参考图，可上传或从时间树选节点。' });

      set({ running: true, error: null });
      const t0 = performance.now();
      try {
        const params = {
          size: s.size,
          output_format: s.outputFormat,
          response_format: s.responseFormat,
          watermark: s.watermark,
          prompt_extend: s.promptExtend,
        };
        const isEdit = s.mode === 'edit';
        // 编辑模式：把本地 / 相对地址（如 /api/image/<id>）转成 data URL，
        // 公网 http(s) 链接和已上传的 data URL 原样放行。
        const images = isEdit
          ? await Promise.all(
              s.images.map(async (i) => {
                let url = i.image_url;
                if (!/^(https?:|data:)/i.test(url)) url = await toDataUrl(url);
                return { image_url: url };
              })
            )
          : undefined;
        const body = isEdit
          ? {
              model: MODEL,
              images,
              prompt,
              n: 1,
              size: params.size,
              response_format: params.response_format,
              watermark: params.watermark,
              prompt_extend: params.prompt_extend,
            }
          : { model: MODEL, prompt, n: 1, ...params };

        const src = await requestImage({
          baseUrl: s.baseUrl,
          apiKey: s.apiKey,
          path: isEdit ? '/images/edits' : '/images/generations',
          body,
        });

        const elapsedMs = Math.round(performance.now() - t0);
        // 生成期间可能已切换项目：结果只回填到发起生成的那个项目
        const stillHere = () => get().projectId === s.projectId;
        const projectName = s.projects.find((p) => p.id === s.projectId)?.name;
        if (stillHere()) {
          set({ result: { src, nodeId: null, mode: s.mode, params, prompt, elapsedMs } });
        }

        // 归档到发起生成的项目 output/projects/<pid>/
        const parentId = isEdit ? s.images[0]?.sourceNodeId || null : null;
        try {
          const node = await saveNode(s.projectId, {
            mode: s.mode,
            prompt,
            parentId,
            elapsedMs,
            params,
            ...(src.startsWith('data:') ? { imageBase64: src } : { imageUrl: src }),
          });
          if (stillHere()) {
            set((st) => ({ result: { ...st.result, nodeId: node.id }, selectedId: node.id }));
          }
          await get().loadTree();
          await get().loadProjects();
          set({
            toast: stillHere()
              ? `已归档节点 ${node.id}`
              : `已归档到「${projectName || s.projectId}」的节点 ${node.id}`,
          });
        } catch (e) {
          set({ toast: `归档失败：${e.message}` });
        }
      } catch (err) {
        let m = err?.message || String(err);
        if (err instanceof TypeError && /Failed to fetch|NetworkError/i.test(m)) {
          m = `网络请求失败，确认服务已启动（npm start 或 npm run dev），或 Base URL 是否正确。原始错误：${m}`;
        }
        set({ error: m });
      } finally {
        set({ running: false });
      }
    },
  };
});
