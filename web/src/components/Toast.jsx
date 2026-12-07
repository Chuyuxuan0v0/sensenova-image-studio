import { useStore } from '../store.js';

/** 顶部居中的轻提示 */
export default function Toast() {
  const toast = useStore((s) => s.toast);
  return (
    <div
      aria-live="polite"
      className={`pointer-events-none fixed left-1/2 top-20 z-50 -translate-x-1/2 transition-all duration-500 ease-[var(--ease-spring)] ${
        toast ? 'translate-y-0 opacity-100' : '-translate-y-2 opacity-0'
      }`}
    >
      {toast ? (
        <div className="shell">
          <div className="core blur-glass px-4 py-2 text-[15px] font-medium text-ink">{toast}</div>
        </div>
      ) : null}
    </div>
  );
}
