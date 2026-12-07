import { useEffect } from 'react';
import { Columns, DownloadSimple, PaintBrush, X } from '@phosphor-icons/react';
import { useStore } from '../store.js';
import { nodeImage } from '../api.js';
import { modelLabel } from './ImageNode.jsx';

/** 全屏看图：单图，或与父节点并排对比 */
export default function Lightbox() {
  const lightbox = useStore((s) => s.lightbox);
  const closeLightbox = useStore((s) => s.closeLightbox);
  const openLightbox = useStore((s) => s.openLightbox);
  const tree = useStore((s) => s.tree);
  const projectId = useStore((s) => s.projectId);
  const branchFrom = useStore((s) => s.branchFrom);

  useEffect(() => {
    if (!lightbox) return undefined;
    const onKey = (e) => e.key === 'Escape' && closeLightbox();
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [lightbox, closeLightbox]);

  if (!lightbox) return null;
  const node = tree.find((n) => n.id === lightbox.nodeId);
  if (!node) return null;
  const parent = node.parentId ? tree.find((n) => n.id === node.parentId) : null;
  const compare = Boolean(lightbox.compare && parent);
  const src = nodeImage(projectId, node.id);

  const download = () => {
    const a = document.createElement('a');
    a.href = src;
    a.download = node.file || `${node.id}.png`;
    document.body.appendChild(a);
    a.click();
    a.remove();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`节点 ${node.id} 大图`}
      className="fixed inset-0 z-50 flex flex-col bg-canvas/92 backdrop-blur-2xl"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) closeLightbox();
      }}
    >
      <header className="flex items-center gap-3 px-4 py-3 sm:px-6">
        <span className="font-mono text-[15px] font-semibold text-ink tnum">{node.id}</span>
        <span className="truncate text-[14.5px] text-ink-3">
          {modelLabel(node.model) || node.model || 'U1.5 Lite'}
        </span>
        <button
          type="button"
          onClick={closeLightbox}
          aria-label="关闭"
          className="ml-auto grid size-9 place-items-center rounded-full border border-hairline text-ink-2 transition-colors hover:bg-shell hover:text-ink"
        >
          <X size={15} weight="light" />
        </button>
      </header>

      <div
        className="flex min-h-0 flex-1 items-center justify-center overflow-hidden px-4 pb-2 sm:px-8"
        onMouseDown={(e) => {
          if (e.target === e.currentTarget) closeLightbox();
        }}
      >
        {compare ? (
          <div className="grid h-full w-full max-w-[1400px] grid-cols-1 gap-4 md:grid-cols-2">
            {[
              { n: parent, label: `父节点 ${parent.id}` },
              { n: node, label: `当前 ${node.id}` },
            ].map(({ n, label }) => (
              <figure key={n.id} className="flex min-h-0 flex-col items-center gap-2">
                <img
                  src={nodeImage(projectId, n.id)}
                  alt={n.prompt || n.id}
                  className="max-h-full min-h-0 w-full flex-1 rounded-[18px] border border-hairline object-contain"
                />
                <figcaption className="font-mono text-[13.5px] text-ink-3">{label}</figcaption>
              </figure>
            ))}
          </div>
        ) : (
          <img
            src={src}
            alt={node.prompt || node.id}
            className="animate-rise max-h-full max-w-full rounded-[18px] border border-hairline object-contain"
          />
        )}
      </div>

      <footer className="flex flex-wrap items-center justify-center gap-2 px-4 py-4">
        {parent && (
          <button
            type="button"
            onClick={() => openLightbox(node.id, !compare)}
            className="pill px-4 py-2 text-[15px] font-medium"
          >
            <Columns size={14} weight="light" />
            {compare ? '只看当前' : `与 ${parent.id} 对比`}
          </button>
        )}
        <button type="button" onClick={download} className="pill px-4 py-2 text-[15px] font-medium">
          <DownloadSimple size={14} weight="light" />
          下载
        </button>
        <button
          type="button"
          onClick={() => {
            closeLightbox();
            branchFrom(node);
          }}
          className="btn-primary py-1.5 pl-4 pr-1.5 text-[15px]"
        >
          基于此编辑
          <span className="btn-icon size-8">
            <PaintBrush size={14} weight="light" />
          </span>
        </button>
      </footer>
    </div>
  );
}
