import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { CircleNotch, Faders, Minus, Plus, PaintBrush, WarningCircle, X, ArrowUp } from '@phosphor-icons/react';
import { useStore } from '../store.js';
import { fieldsFor } from '../catalog.js';
import { channelOf, currentParams, referenceLimit, selectedModel, resolveParams } from '../features/settings/slice.js';
import ModelPicker, { ModelButton } from './ModelPicker.jsx';
import { handlePromptKeyDown } from '../features/prompt-draft.mjs';

function paramSummary(protocol, params) {
  const p = params || {};
  const parts = [];
  if (protocol === 'sensenova') {
    parts.push(p.size && p.size !== 'auto' ? p.size.replace('x', '×') : '自动尺寸');
    parts.push((p.output_format || 'png').toUpperCase());
  } else if (protocol?.startsWith('gemini')) {
    parts.push(p.aspect_ratio || '自动比例');
    if (p.image_size && p.image_size !== 'auto') parts.push(p.image_size);
    if (p.output_format && p.output_format !== 'png') parts.push(p.output_format.toUpperCase());
  } else if (protocol === 'openai-images') {
    parts.push(p.size && p.size !== 'auto' ? p.size.replace('x', '×') : '自动尺寸');
    if (p.quality && p.quality !== 'auto') parts.push(p.quality);
    parts.push((p.output_format || 'png').toUpperCase());
  } else {
    parts.push('默认参数');
  }
  return parts.join(' · ');
}

function RefStrip() {
  const refs = useStore((s) => s.refs);
  const limit = useStore(referenceLimit);
  const removeRef = useStore((s) => s.removeRef);
  const clearRefs = useStore((s) => s.clearRefs);
  const parent = refs.find((r) => r.kind === 'node');

  return (
    <div className="mb-2.5 flex items-center gap-2">
      <div className="flex flex-1 gap-2 overflow-x-auto pb-0.5">
        {refs.map((r, i) => (
          <div
            key={r.id}
            className="group relative size-12 shrink-0 overflow-hidden rounded-[14px] border border-hairline bg-black"
          >
            <img src={r.thumb} alt={`参考图 ${i + 1}`} className="h-full w-full object-cover" />
            {r.kind === 'node' && (
              <span className="absolute bottom-1 left-1 rounded-full bg-black/70 px-1.5 font-mono text-[11.5px] font-semibold text-white">
                {r.nodeId}
              </span>
            )}
            <button
              type="button"
              aria-label={`移除参考图 ${i + 1}`}
              onClick={() => removeRef(r.id)}
              className="absolute right-1 top-1 grid size-4 place-items-center rounded-full bg-black/70 text-white opacity-0 transition-opacity duration-200 group-hover:opacity-100"
            >
              <X size={9} weight="bold" />
            </button>
          </div>
        ))}
      </div>
      <div className="flex shrink-0 flex-col items-end gap-0.5">
        <button
          type="button"
          onClick={clearRefs}
          className="text-[13.5px] text-ink-3 transition-colors hover:text-ink-2"
        >
          清空
        </button>
        {parent && <span className="font-mono text-[12.5px] text-ink-3">挂在 {parent.nodeId} 之下</span>}
        <span className={`font-mono text-[12.5px] tnum ${refs.length >= limit ? 'text-warn' : 'text-ink-3'}`}>
          参考图 {refs.length}/{limit}
        </span>
      </div>
    </div>
  );
}

export default function CommandBar() {
  const prompt = useStore((s) => s.prompt);
  const setPrompt = useStore((s) => s.setPrompt);
  const refs = useStore((s) => s.refs);
  const addRefFromFiles = useStore((s) => s.addRefFromFiles);
  const running = useStore((s) => s.running);
  const run = useStore((s) => s.run);
  const error = useStore((s) => s.error);
  const setError = useStore((s) => s.setError);
  const modelId = useStore(selectedModel);
  const params = useStore(currentParams);
  const setParam = useStore((s) => s.setParam);
  const setParamsOpen = useStore((s) => s.setParamsOpen);
  const paramsOpen = useStore((s) => s.paramsOpen);

  const inspectorOpen = useStore((s) => s.inspectorOpen);
  const selectedId = useStore((s) => s.selectedId);
  const tree = useStore((s) => s.tree);
  const focusNonce = useStore((s) => s.focusNonce);

  // 右侧有抽屉打开时，命令栏让出位置，避免互相遮挡
  const sheetOpen = paramsOpen || (inspectorOpen && tree.some((n) => n.id === selectedId));

  const [pickerOpen, setPickerOpen] = useState(false);
  const taRef = useRef(null);

  const channel = useStore(channelOf);
  const protocol = channel?.protocol || 'openai-images';
  // current 的身份必须稳定，否则下面的 useMemo 每次渲染都重算 paramSummary
  const current = useMemo(() => resolveParams(protocol, modelId, params), [protocol, modelId, params]);
  const summary = useMemo(() => paramSummary(protocol, current), [protocol, current]);
  const maxCount = fieldsFor(protocol, modelId)?.find((f) => f.key === 'n')?.max || 1;
  const count = Number(current.n) || 1;
  const isEdit = refs.length > 0;

  useLayoutEffect(() => {
    if (CSS.supports('field-sizing', 'content')) return;
    const el = taRef.current;
    if (!el) return;
    const fit = () => {
      el.style.height = 'auto';
      el.style.height = `${el.scrollHeight}px`;
    };
    fit();
    window.addEventListener('resize', fit);
    return () => window.removeEventListener('resize', fit);
  }, [prompt, isEdit, sheetOpen]);

  useEffect(() => {
    if (focusNonce) taRef.current?.focus();
  }, [focusNonce]);

  return (
    <div
      className={`pointer-events-none fixed inset-x-0 bottom-3 z-30 flex justify-center px-3 transition-[padding] duration-500 ease-[var(--ease-spring)] sm:bottom-6 sm:px-6 ${
        sheetOpen ? 'lg:pr-[420px]' : ''
      }`}
    >
      <div className="shell pointer-events-auto w-full max-w-[880px]">
        <div className="core blur-glass relative px-3 pt-3 pb-2.5 sm:px-4">
          {pickerOpen && <ModelPicker onClose={() => setPickerOpen(false)} />}

          {refs.length > 0 && <RefStrip />}

          <textarea
            ref={taRef}
            id="prompt-input"
            aria-label="提示词"
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            onKeyDown={(e) => handlePromptKeyDown(e, { running, prompt, run })}
            onPaste={(e) => {
              const files = Array.from(e.clipboardData?.files || []).filter((f) => f.type.startsWith('image/'));
              if (files.length) {
                e.preventDefault();
                addRefFromFiles(files);
              }
            }}
            rows={1}
            placeholder={
              isEdit
                ? '描述要改成什么，例如：把背景换成雪山，人物保持不变'
                : '描述你想要的画面，例如：一只海獭宝宝漂在平静海面上，柔和晨光，写实摄影'
            }
            className="block max-h-[200px] min-h-10 w-full resize-none bg-transparent py-1.5 text-[17px] leading-7 text-ink placeholder:text-ink-3"
          />

          {error && (
            <div className="mt-2 flex items-start gap-2 rounded-[14px] border border-err/25 bg-err/10 px-3 py-2 text-[14.5px] leading-relaxed text-err">
              <WarningCircle size={14} weight="light" className="mt-px shrink-0" />
              <span className="min-w-0 flex-1 break-words">{error}</span>
              <button
                type="button"
                onClick={() => setError(null)}
                aria-label="关闭错误"
                className="shrink-0 text-err/70 transition-colors hover:text-err"
              >
                <X size={12} weight="bold" />
              </button>
            </div>
          )}

          <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
            <div className="relative">
              <ModelButton open={pickerOpen} onOpen={() => setPickerOpen((v) => !v)} />
            </div>

            <button
              type="button"
              onClick={() => setParamsOpen(!paramsOpen)}
              aria-expanded={paramsOpen}
              className="pill max-w-[260px] min-w-0 shrink-0 whitespace-nowrap px-3 py-2 text-[14.5px] font-medium"
              title="打开参数"
            >
              <Faders size={13} weight="light" className="shrink-0" />
              <span className="truncate">{summary}</span>
            </button>

            {maxCount > 1 && (
              <div className="pill shrink-0 whitespace-nowrap px-1 py-1" title="生成数量">
                <button
                  type="button"
                  aria-label="减少数量"
                  disabled={count <= 1}
                  onClick={() => setParam(protocol, 'n', Math.max(1, count - 1))}
                  className="grid size-6 place-items-center rounded-full text-ink-2 transition-colors hover:bg-shell hover:text-ink disabled:opacity-30"
                >
                  <Minus size={11} weight="light" />
                </button>
                <span className="min-w-[14px] text-center font-mono text-[14.5px] text-ink tnum">{count}</span>
                <button
                  type="button"
                  aria-label="增加数量"
                  disabled={count >= maxCount}
                  onClick={() => setParam(protocol, 'n', Math.min(maxCount, count + 1))}
                  className="grid size-6 place-items-center rounded-full text-ink-2 transition-colors hover:bg-shell hover:text-ink disabled:opacity-30"
                >
                  <Plus size={11} weight="light" />
                </button>
              </div>
            )}

            <span className="hidden flex-1 sm:block" />

            <span className="hidden shrink-0 whitespace-nowrap font-mono text-[13px] text-ink-3 lg:inline">
              Enter 发送 · Shift + Enter 换行
            </span>

            <button
              type="button"
              disabled={running}
              onClick={() => run()}
              className="btn-primary ml-auto shrink-0 whitespace-nowrap py-1.5 pl-4 pr-1.5 text-[16px] sm:ml-0"
            >
              {running ? (
                <>
                  生成中
                  <span className="btn-icon size-8">
                    <CircleNotch size={15} weight="bold" className="animate-spin" />
                  </span>
                </>
              ) : (
                <>
                  {isEdit ? '开始编辑' : '生成'}
                  <span className="btn-icon size-8">
                    {isEdit ? <PaintBrush size={15} weight="light" /> : <ArrowUp size={15} weight="bold" />}
                  </span>
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
