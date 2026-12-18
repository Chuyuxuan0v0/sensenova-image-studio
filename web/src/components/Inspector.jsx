import { useMemo } from 'react';
import { ArrowSquareOut, Columns, Copy, DownloadSimple, PaintBrush, Sparkle, Trash, X } from '@phosphor-icons/react';
import { useStore } from '../store.js';
import { nodeImage } from '../api.js';
import { describeParams, modelLabel } from '../catalog.js';

const fmtTime = (iso) => {
  if (!iso) return null;
  const d = new Date(iso);
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
};

function Row({ k, v }) {
  if (v == null || v === '') return null;
  return (
    <div className="flex items-baseline justify-between gap-3 border-b border-hairline py-2 last:border-0">
      <dt className="shrink-0 text-[14px] text-ink-3">{k}</dt>
      <dd className="min-w-0 truncate text-right font-mono text-[14px] text-ink-2 tnum">{String(v)}</dd>
    </div>
  );
}

function Action({ icon: Icon, label, onClick, primary, danger, href, title }) {
  const cls = [
    'inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-[14.5px] font-medium transition-all duration-300 ease-[var(--ease-spring)] active:scale-[0.98]',
    primary
      ? 'border-transparent bg-accent text-white hover:brightness-110'
      : danger
        ? 'border-hairline text-ink-2 hover:border-err/50 hover:text-err'
        : 'border-hairline text-ink-2 hover:border-hairline-2 hover:text-ink',
  ].join(' ');
  if (href) {
    return (
      <a href={href} target="_blank" rel="noreferrer" className={cls} title={title}>
        <Icon size={13} weight="light" />
        {label}
      </a>
    );
  }
  return (
    <button type="button" onClick={onClick} className={cls} title={title}>
      <Icon size={13} weight="light" />
      {label}
    </button>
  );
}

/** 选中节点后才滑出的检查器：看大图、读参数、开分支 */
export default function Inspector() {
  const tree = useStore((s) => s.tree);
  const projectId = useStore((s) => s.projectId);
  const selectedId = useStore((s) => s.selectedId);
  const inspectorOpen = useStore((s) => s.inspectorOpen);
  const paramsOpen = useStore((s) => s.paramsOpen);
  const settingsOpen = useStore((s) => s.settingsOpen);
  const closeInspector = useStore((s) => s.closeInspector);
  const branchFrom = useStore((s) => s.branchFrom);
  const reuse = useStore((s) => s.reuse);
  const deleteNode = useStore((s) => s.deleteNode);
  const openLightbox = useStore((s) => s.openLightbox);
  const setToast = useStore((s) => s.setToast);

  const node = useMemo(() => tree.find((n) => n.id === selectedId) || null, [tree, selectedId]);
  const visible = inspectorOpen && Boolean(node) && !paramsOpen && !settingsOpen;

  if (!node) return null;

  const protocol = node.protocol || 'sensenova';
  const src = nodeImage(projectId, node.id);
  const parent = node.parentId ? tree.find((n) => n.id === node.parentId) : null;
  const rows = describeParams(protocol, node.params);
  const refNodes = (node.refs || []).filter((r) => r.nodeId);

  const download = () => {
    const a = document.createElement('a');
    a.href = src;
    a.download = node.file || `${node.id}.png`;
    document.body.appendChild(a);
    a.click();
    a.remove();
  };

  const copy = async (text, okMsg) => {
    try {
      await navigator.clipboard.writeText(text);
      setToast(okMsg);
    } catch {
      setToast('复制失败');
    }
  };

  return (
    <aside
      aria-label="节点检查器"
      aria-hidden={!visible}
      className={`sheet fixed bottom-3 right-3 top-16 z-30 w-[min(94vw,380px)] sm:bottom-4 sm:right-4 sm:top-20 ${
        visible ? 'sheet-in' : 'sheet-out'
      }`}
    >
      <div className="shell h-full">
        <div className="core-solid flex h-full flex-col overflow-hidden">
          <header className="flex items-center gap-2 border-b border-hairline px-4 py-3">
            <span className="font-mono text-[15px] font-semibold text-ink tnum">{node.id}</span>
            <span className="text-[14px] text-ink-3">{node.mode === 'edit' ? '图片编辑' : '文生图'}</span>
            {parent && (
              <button
                type="button"
                onClick={() => useStore.getState().select(parent.id)}
                className="rounded-full border border-hairline px-2 py-0.5 font-mono text-[13px] text-ink-3 transition-colors hover:border-hairline-2 hover:text-ink"
                title="跳到父节点"
              >
                ← {parent.id}
              </button>
            )}
            <button
              type="button"
              onClick={closeInspector}
              aria-label="关闭检查器"
              className="ml-auto grid size-7 place-items-center rounded-full text-ink-3 transition-colors hover:bg-shell hover:text-ink"
            >
              <X size={13} weight="light" />
            </button>
          </header>

          <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4">
            <button
              type="button"
              onClick={() => openLightbox(node.id, false)}
              className="group relative block w-full overflow-hidden rounded-[18px] border border-hairline bg-canvas"
              title="点击看大图"
            >
              <img
                src={src}
                alt={node.prompt || node.id}
                className="max-h-[38vh] w-full object-contain transition-transform duration-700 ease-[var(--ease-spring)] group-hover:scale-[1.02]"
              />
              <span className="pointer-events-none absolute bottom-2 right-2 rounded-full border border-white/15 bg-black/55 px-2 py-0.5 text-[13px] text-white/85 opacity-0 backdrop-blur-md transition-opacity duration-300 group-hover:opacity-100">
                看大图
              </span>
            </button>

            {parent && (
              <button
                type="button"
                onClick={() => openLightbox(node.id, true)}
                className="pill mt-2.5 w-full justify-center px-3 py-1.5 text-[14.5px] font-medium"
              >
                <Columns size={13} weight="light" />
                与父节点 {parent.id} 对比
              </button>
            )}

            {/* Prompt */}
            <div className="mt-4">
              <div className="mb-1.5 flex items-center justify-between">
                <span className="text-[14px] font-medium text-ink-2">Prompt</span>
                {node.prompt && (
                  <button
                    type="button"
                    onClick={() => copy(node.prompt, 'Prompt 已复制')}
                    className="inline-flex items-center gap-1 text-[13.5px] text-ink-3 transition-colors hover:text-ink"
                  >
                    <Copy size={11} weight="light" />
                    复制
                  </button>
                )}
              </div>
              <p className="max-h-[132px] overflow-y-auto whitespace-pre-wrap rounded-[14px] border border-hairline bg-surface-2 px-3 py-2.5 text-[15px] leading-relaxed text-ink-2">
                {node.prompt || '无 prompt'}
              </p>
            </div>

            {node.text && (
              <div className="mt-4">
                <span className="mb-1.5 block text-[14px] font-medium text-ink-2">模型附带的文字</span>
                <p className="max-h-[120px] overflow-y-auto whitespace-pre-wrap rounded-[14px] border border-hairline bg-surface-2 px-3 py-2.5 text-[14.5px] leading-relaxed text-ink-2">
                  {node.text}
                </p>
              </div>
            )}

            {refNodes.length > 0 && (
              <div className="mt-4">
                <span className="mb-1.5 block text-[14px] font-medium text-ink-2">参考图</span>
                <div className="flex gap-2">
                  {refNodes.map((r) => {
                    const refNode = tree.find((n) => n.id === r.nodeId);
                    if (!refNode) return null;
                    return (
                      <button
                        key={r.nodeId}
                        type="button"
                        onClick={() => useStore.getState().select(refNode.id)}
                        className="group relative size-14 overflow-hidden rounded-[12px] border border-hairline bg-black"
                        title={`跳到 ${r.nodeId}`}
                      >
                        <img src={nodeImage(projectId, r.nodeId)} alt="" className="h-full w-full object-cover" />
                        <span className="absolute bottom-0.5 left-0.5 rounded-full bg-black/70 px-1 font-mono text-[11px] text-white">
                          {r.nodeId}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            <dl className="mt-4">
              <Row k="模型" v={modelLabel(node.model) || node.model || 'U1.5 Lite'} />
              {node.size && <Row k="实际尺寸" v={String(node.size).replace('x', '×')} />}
              <Row k="渠道" v={node.provider || (protocol === 'sensenova' ? 'sensenova' : null)} />
              {rows.map(([k, v]) => (
                <Row key={k} k={k} v={v} />
              ))}
              <Row k="耗时" v={node.elapsedMs ? `${(node.elapsedMs / 1000).toFixed(1)}s` : null} />
              <Row k="创建于" v={fmtTime(node.created)} />
              {node.usage?.total_tokens ? <Row k="tokens" v={node.usage.total_tokens} /> : null}
            </dl>
          </div>

          <footer className="space-y-2 border-t border-hairline px-4 py-3">
            <div className="flex flex-wrap gap-1.5">
              <Action icon={PaintBrush} label="基于此编辑" primary onClick={() => branchFrom(node)} />
              <Action icon={Sparkle} label="复用参数" onClick={() => reuse(node)} />
              <Action icon={DownloadSimple} label="下载" onClick={download} />
              <Action
                icon={Copy}
                label="复制地址"
                onClick={() => copy(new URL(src, location.origin).href, '图片地址已复制')}
              />
              <Action icon={ArrowSquareOut} label="打开" href={src} />
              <Action
                icon={Trash}
                label="移除"
                danger
                onClick={() => {
                  if (window.confirm(`从时间树移除节点 ${node.id}？磁盘文件会保留，不影响其它分支。`)) deleteNode(node);
                }}
              />
            </div>
            <p className="text-[13.5px] leading-relaxed text-ink-3">
              已归档到 <span className="font-mono">output/projects/{projectId}/</span>，图片由本机服务提供，不随 CDN
              链接过期。
            </p>
          </footer>
        </div>
      </div>
    </aside>
  );
}
