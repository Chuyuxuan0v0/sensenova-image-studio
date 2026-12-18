import { useEffect } from 'react';
import { bootstrap, useStore } from './store.js';
import Canvas from './components/Canvas.jsx';
import TopBar from './components/TopBar.jsx';
import CommandBar from './components/CommandBar.jsx';
import ParamsDrawer from './components/ParamsDrawer.jsx';
import SettingsSheet from './components/SettingsSheet.jsx';
import Inspector from './components/Inspector.jsx';
import Lightbox from './components/Lightbox.jsx';
import Toast from './components/Toast.jsx';

export default function App() {
  useEffect(() => {
    bootstrap();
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
