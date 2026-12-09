import { memo, useEffect, useState } from 'react';
import { Handle, Position } from '@xyflow/react';
import { PaintBrush, DownloadSimple, Trash, CircleNotch, Sparkle } from '@phosphor-icons/react';
import { nodeImage } from '../api.js';
import { shortParamTag } from '../catalog.js';

const MODEL_LABEL = {
  'sensenova-u1.5-lite': 'U1.5 Lite',
  'gemini-nano-banana-2.1': 'NB 2.1',
  'gemini-3.1-flash-image': 'NB 2',
  'gemini-3.1-flash-lite-image': 'NB 2 Lite',
  'gemini-3-pro-image': 'NB Pro',
  'gemini-2.5-flash-image': 'NB 2.5',
  'gpt-image-2.5-sunburst': 'GPT 2.5 Sunburst',
  'gpt-image-2.5-flare': 'GPT 2.5 Flare',
  'gpt-image-2': 'GPT 2',
  'gpt-image-1.5': 'GPT 1.5',
  'gpt-image-1-mini': 'GPT 1 mini',
  'chatgpt-image-latest': 'ChatGPT Image',
};

export const modelLabel = (id) => (id ? MODEL_LABEL[id] || id : null);

const iconBtn =
  'grid size-7 place-items-center rounded-full border border-white/15 bg-black/55 text-white/90 backdrop-blur-md transition-all duration-300 ease-[var(--ease-spring)] hover:bg-black/75 hover:text-white active:scale-95';

/**
 * 时间树上的一个节点卡片。
 * 外层托盘 + 内芯的双层结构；图片占满，文字信息压在底部渐变上。
 */
function ImageNode({ data, selected }) {
  const { node, projectId, onBranch, onDownload, onDelete } = data;
  const isEdit = node.mode === 'edit';
  const protocol = node.protocol || 'sensenova';
  const tag = shortParamTag(protocol, node.params);
  const model = modelLabel(node.model) || (protocol === 'sensenova' ? 'U1.5 Lite' : null);

  return (
    <div
      className={[
        'group relative w-[236px] rounded-[24px] p-[5px] transition-all duration-500 ease-[var(--ease-spring)]',
        selected ? 'ring-2 ring-accent' : 'ring-1 ring-hairline hover:ring-hairline-2',
      ].join(' ')}
      style={{
        background: 'var(--c-shell)',
        boxShadow: selected ? 'var(--shadow-node-hover)' : 'var(--shadow-node)',
        transform: selected ? 'scale(1.015)' : undefined,
      }}
    >
      <Handle type="target" position={Position.Left} />
      <div className="overflow-hidden rounded-[19px] border border-hairline bg-surface">
        <div className="relative aspect-[4/3] overflow-hidden bg-black">
          <img
            src={nodeImage(projectId, node.id)}
            alt={node.prompt || `节点 ${node.id}`}
            loading="lazy"
            draggable={false}
            className="h-full w-full object-cover transition-transform duration-700 ease-[var(--ease-spring)] group-hover:scale-[1.035]"
          />

          {/* 顶部信息：模型徽标 + 悬停操作 */}
          <div className="pointer-events-none absolute inset-x-0 top-0 flex items-start justify-between gap-2 bg-gradient-to-b from-black/60 to-transparent p-2.5">
            <span className="inline-flex max-w-[62%] items-center gap-1.5 rounded-full border border-white/15 bg-black/45 px-2 py-0.5 font-mono text-[12.5px] tracking-wide text-white/90 backdrop-blur-md">
              <span
                className={`size-1.5 shrink-0 rounded-full ${isEdit ? 'bg-amber-300' : 'bg-emerald-300'}`}
                aria-hidden
              />
              <span className="truncate">{model || node.id}</span>
            </span>

            <span className="pointer-events-auto flex gap-1 opacity-0 transition-opacity duration-300 group-hover:opacity-100">
              <button
                type="button"
                className={iconBtn}
                title="基于此编辑"
                aria-label="基于此编辑"
                onClick={(e) => {
                  e.stopPropagation();
                  onBranch(node);
                }}
              >
                <PaintBrush size={13} weight="light" />
              </button>
              <button
                type="button"
                className={iconBtn}
                title="下载"
                aria-label="下载"
                onClick={(e) => {
                  e.stopPropagation();
                  onDownload(node);
                }}
              >
                <DownloadSimple size={13} weight="light" />
              </button>
              <button
                type="button"
                className={iconBtn}
                title="从树中移除"
                aria-label="从树中移除"
                onClick={(e) => {
                  e.stopPropagation();
                  onDelete(node);
                }}
              >
                <Trash size={13} weight="light" />
              </button>
            </span>
          </div>

          {/* 底部：prompt 两行 */}
          <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/85 via-black/45 to-transparent px-3 pb-2.5 pt-8">
            <p className="line-clamp-2 text-[13.5px] leading-[14px] text-white/85">{node.prompt || '无 prompt'}</p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 px-3 py-2">
          <span className="font-mono text-[13.5px] font-semibold text-ink tnum">{node.id}</span>
          <span className="text-[13px] text-ink-3">{isEdit ? '编辑' : '生成'}</span>
          {tag && <span className="ml-auto truncate font-mono text-[12.5px] text-ink-3 tnum">{tag}</span>}
        </div>
      </div>
      <Handle type="source" position={Position.Right} />
    </div>
  );
}

/** 生成中的占位卡片：位置由画布布局给出，显示已等待秒数 */
function PendingNode({ data }) {
  const { pending } = data;
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(t);
  }, []);
  const seconds = Math.max(0, Math.floor((now - pending.startedAt) / 1000));

  return (
    <div
      className="relative w-[236px] rounded-[24px] p-[5px] ring-1 ring-accent/40"
      style={{ background: 'var(--c-shell)', boxShadow: 'var(--shadow-node)' }}
    >
      <Handle type="target" position={Position.Left} />
      <div className="overflow-hidden rounded-[19px] border border-hairline bg-surface">
        <div className="shimmer relative grid aspect-[4/3] place-items-center overflow-hidden bg-surface-2">
          <div className="flex flex-col items-center gap-2">
            <CircleNotch size={22} weight="light" className="animate-spin text-accent" />
            <span className="font-mono text-[13.5px] text-ink-2 tnum">
              {pending.count > 1 ? `${pending.count} 张 · ` : ''}
              {seconds}s
            </span>
          </div>
        </div>
        <div className="flex items-center gap-1.5 px-3 py-2">
          <Sparkle size={11} weight="light" className="text-accent" />
          <span className="text-[13px] text-ink-2">生成中</span>
          <span className="ml-auto truncate text-[12.5px] text-ink-3">{pending.prompt}</span>
        </div>
      </div>
    </div>
  );
}

export default memo(ImageNode);
export const PendingNodeMemo = memo(PendingNode);
