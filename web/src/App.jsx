import { useEffect } from 'react';
import { bootstrap, useStore } from './store.js';
import { DRAFT_MESSAGE, READY_MESSAGE, parentOrigin, restorePromptFromMessage } from './features/prompt-draft.mjs';
import Canvas from './components/Canvas.jsx';
import TopBar from './components/TopBar.jsx';
import CommandBar from './components/CommandBar.jsx';
import ParamsDrawer from './components/ParamsDrawer.jsx';
import SettingsSheet from './components/SettingsSheet.jsx';
import Inspector from './components/Inspector.jsx';
import Lightbox from './components/Lightbox.jsx';
import Toast from './components/Toast.jsx';

export default function App() {
  const managed = useStore((s) => s.managed);

  useEffect(() => {
    const queryTheme = new URLSearchParams(window.location.search).get('theme');
    if (queryTheme === 'light' || queryTheme === 'dark') {
      useStore.getState().setTheme(queryTheme);
    }
    bootstrap();
  }, []);

  // managed 由 bootstrap 异步设置：就绪后通知宿主；若用户已在启动窗口内编辑/清空过，直接同步最新草稿而非请求旧草稿恢复。
  // 未编辑时不主动回推 localStorage 旧值，避免在 localStorage 写入失败时覆盖宿主更新的草稿。
  useEffect(() => {
    if (!managed) return;
    if (typeof window === 'undefined' || !window.parent || window.parent === window) return;
    const origin = parentOrigin(typeof document !== 'undefined' ? document : null);
    try {
      const { prompt, promptTouched } = useStore.getState();
      if (promptTouched) {
        window.parent.postMessage({ type: DRAFT_MESSAGE, prompt }, origin);
      } else {
        window.parent.postMessage({ type: READY_MESSAGE }, origin);
      }
    } catch {
      /* 宿主窗口不可达时忽略 */
    }
  }, [managed]);

  // 响应宿主窗口消息：同步主题 / 刷新画布 / 跳转节点（仅托管模式且来自父窗口）
  useEffect(() => {
    let navigateSeq = 0;
    const onMessage = async (event) => {
      if (event.source !== window.parent) return;
      const msg = event.data;
      if (!msg || typeof msg !== 'object') return;
      const state = useStore.getState();
      if (!state.managed) return;
      if (msg.type === 'ftk-studio-restore-draft') {
        const next = restorePromptFromMessage(msg, state.prompt, state.promptTouched);
        if (next !== null) state.setPrompt(next);
      } else if (msg.type === 'ftk-studio-theme' && (msg.theme === 'light' || msg.theme === 'dark')) {
        state.setTheme(msg.theme);
      } else if (msg.type === 'ftk-studio-refresh') {
        await state.loadProviders();
        await state.loadProjects();
        await state.loadTree();
      } else if (msg.type === 'ftk-studio-navigate') {
        const seq = ++navigateSeq;
        await state.loadProjects();
        if (seq !== navigateSeq) return;
        const current = useStore.getState();
        if (msg.projectId && msg.projectId !== current.projectId) {
          await current.selectProject(msg.projectId);
        } else {
          await current.loadTree();
        }
        if (seq !== navigateSeq) return;
        if (msg.nodeId) useStore.getState().select(msg.nodeId);
      }
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, []);

  // Esc 依次收起最上层的浮层
  useEffect(() => {
    const onKey = (e) => {
      if (e.key !== 'Escape' || e.defaultPrevented || document.querySelector('[role="dialog"][data-state="open"]'))
        return;
      const s = useStore.getState();
      if (s.lightbox) return s.closeLightbox();
      if (s.settingsOpen) return;
      if (s.paramsOpen) return s.setParamsOpen(false);
      if (s.inspectorOpen) return s.closeInspector();
      return undefined;
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);

  return (
    <div className="relative h-dvh w-full overflow-hidden">
      <main className="absolute inset-0 z-0">
        <Canvas />
      </main>
      <TopBar />
      <Inspector />
      <ParamsDrawer />
      <SettingsSheet />
      <CommandBar />
      <Lightbox />
      <Toast />
    </div>
  );
}
