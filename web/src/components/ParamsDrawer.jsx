import { useMemo } from 'react';
import { ArrowCounterClockwise, CaretDown, Check, Key, Minus, Plus, X } from '@phosphor-icons/react';
import { Select } from 'radix-ui';
import { useStore } from '../store.js';
import { fieldsFor, PROTOCOL_INFO, RATIOS, modelById, validSize, U16 } from '../catalog.js';
import { channelOf, currentParams, selectedModel, resolveParams } from '../features/settings/slice.js';

function Segmented({ options, value, onChange }) {
  return (
    <div className="flex flex-wrap gap-1 rounded-[14px] border border-hairline bg-surface-2 p-1">
      {options.map(([v, label]) => {
        const active = v === value;
        return (
          <button
            key={v}
            type="button"
            onClick={() => onChange(v)}
            aria-pressed={active}
            className={[
              'flex-1 whitespace-nowrap rounded-[10px] px-2.5 py-1.5 text-[14.5px] font-medium transition-all duration-300 ease-[var(--ease-spring)]',
              active ? 'brand-seg-active bg-accent text-white' : 'text-ink-2 hover:text-ink',
            ].join(' ')}
          >
            {label}
          </button>
        );
      })}
    </div>
  );
}

function Toggle({ label, desc, checked, onChange }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className="flex w-full items-center justify-between gap-3 rounded-[14px] border border-hairline bg-surface-2 px-3 py-2.5 text-left transition-colors duration-300 hover:border-hairline-2"
    >
      <span className="min-w-0">
        <span className="block text-[15px] font-medium text-ink">{label}</span>
        {desc && <span className="block text-[13.5px] text-ink-3">{desc}</span>}
      </span>
      <span
        data-checked={checked}
        className={`brand-toggle-track relative h-[20px] w-[34px] shrink-0 rounded-full transition-colors duration-300 ${
          checked ? 'bg-accent' : 'bg-hairline-2'
        }`}
      >
        <span
          data-checked={checked}
          className={`brand-toggle-knob absolute top-[3px] size-3.5 rounded-full bg-white transition-transform duration-500 ease-[var(--ease-spring)] ${
            checked ? 'translate-x-[17px]' : 'translate-x-[3px]'
          }`}
        />
      </span>
    </button>
  );
}

function RatioGrid({ value, options, onChange }) {
  return (
    <div className="grid grid-cols-4 gap-1.5">
      {options.map((r) => {
        const active = r.v === value;
        const w = r.w ? Math.max(6, Math.round((r.w / Math.max(r.w, r.h)) * 22)) : 22;
        const h = r.h ? Math.max(6, Math.round((r.h / Math.max(r.w, r.h)) * 22)) : 22;
        return (
          <button
            key={r.v || 'auto'}
            type="button"
            onClick={() => onChange(r.v)}
            aria-pressed={active}
            className={[
              'flex flex-col items-center gap-1.5 rounded-[14px] border px-1 py-2 transition-all duration-300 ease-[var(--ease-spring)]',
              active
                ? 'border-accent/60 bg-accent-soft text-ink'
                : 'border-hairline text-ink-2 hover:border-hairline-2 hover:text-ink',
            ].join(' ')}
          >
            <span className="grid h-[24px] place-items-center">
              <span
                className={`rounded-[3px] border ${active ? 'border-accent' : 'border-ink-3'}`}
                style={{ width: w, height: h }}
              />
            </span>
            <span className="font-mono text-[13px] tnum">{r.label}</span>
          </button>
        );
      })}
    </div>
  );
}

function CountStepper({ value, max, onChange }) {
  const n = Number(value) || 1;
  const stepBtn =
    'grid size-8 place-items-center rounded-full text-ink-2 transition-all duration-300 ease-[var(--ease-spring)] hover:bg-shell hover:text-ink active:scale-95 disabled:opacity-30';
  return (
    <div className="flex items-center gap-1.5 rounded-[14px] border border-hairline bg-surface-2 p-1">
      <button
        type="button"
        aria-label="减少数量"
        disabled={n <= 1}
        onClick={() => onChange(Math.max(1, n - 1))}
        className={stepBtn}
      >
        <Minus size={12} weight="light" />
      </button>
      <span className="min-w-[28px] text-center font-mono text-[15px] text-ink tnum">{n}</span>
      <button
        type="button"
        aria-label="增加数量"
        disabled={n >= max}
        onClick={() => onChange(Math.min(max, n + 1))}
        className={stepBtn}
      >
        <Plus size={12} weight="light" />
      </button>
      <span className="ml-auto pr-2 text-[13.5px] text-ink-3">一次最多 {max} 张</span>
    </div>
  );
}

function Field({ field, value, onChange, extra, modelId, protocol }) {
  if (field.type === 'toggle')
    return <Toggle label={field.label} desc={field.desc} checked={Boolean(value)} onChange={onChange} />;
  return (
    <div className="space-y-2">
      <div className={field.hint ? 'flex flex-col gap-0.5' : 'flex items-center gap-2'}>
        <span className="shrink-0 whitespace-nowrap text-[14.5px] font-medium text-ink-2">{field.label}</span>
        {field.hint && <span className="break-words text-left text-[13px] leading-snug text-ink-3">{field.hint}</span>}
      </div>
      {field.type === 'segment' && <Segmented options={field.options} value={value} onChange={onChange} />}
      {field.type === 'ratio' && <RatioGrid value={value} options={extra} onChange={onChange} />}
      {field.type === 'select' && (
        <div className="space-y-1.5">
          <Select.Root value={value || undefined} onValueChange={onChange}>
            <Select.Trigger
              aria-label={field.label}
              className="field flex cursor-pointer items-center justify-between gap-2 px-3 py-2 text-left font-mono text-[14.5px]"
            >
              <span className="min-w-0 truncate">
                <Select.Value />
              </span>
              <CaretDown size={12} weight="light" className="shrink-0 text-ink-3" />
            </Select.Trigger>
            <Select.Portal>
              <Select.Content
                position="popper"
                sideOffset={6}
                collisionPadding={12}
                className="z-50 max-h-[min(16rem,var(--radix-select-content-available-height))] w-[var(--radix-select-trigger-width)] overflow-y-auto rounded-2xl border border-hairline bg-surface p-1 shadow-lg"
              >
                <Select.Viewport>
                  {field.options.map(([v, label]) => (
                    <Select.Item
                      key={v}
                      value={v}
                      className="relative flex cursor-pointer select-none items-center gap-2 rounded-xl px-2.5 py-2 pr-8 font-mono text-[14px] text-ink-2 outline-none transition-colors data-[highlighted]:bg-shell data-[highlighted]:text-ink data-[state=checked]:font-medium data-[state=checked]:text-ink"
                    >
                      <Select.ItemText>{label}</Select.ItemText>
                      <Select.ItemIndicator className="absolute right-2 inline-flex items-center text-accent">
                        <Check size={13} weight="bold" />
                      </Select.ItemIndicator>
                    </Select.Item>
                  ))}
                  {!field.options.some(([v]) => v === value) && value && (
                    <Select.Item
                      key={value}
                      value={value}
                      className="relative flex cursor-pointer select-none items-center gap-2 rounded-xl px-2.5 py-2 pr-8 font-mono text-[14px] text-ink-2 outline-none transition-colors data-[highlighted]:bg-shell data-[highlighted]:text-ink data-[state=checked]:font-medium data-[state=checked]:text-ink"
                    >
                      <Select.ItemText>{value}（自定义）</Select.ItemText>
                      <Select.ItemIndicator className="absolute right-2 inline-flex items-center text-accent">
                        <Check size={13} weight="bold" />
                      </Select.ItemIndicator>
                    </Select.Item>
                  )}
                </Select.Viewport>
              </Select.Content>
            </Select.Portal>
          </Select.Root>
          {field.custom && (
            <input
              type="text"
              value={field.options.some(([v]) => v === value) ? '' : value || ''}
              onChange={(e) => onChange(e.target.value.replace(/[X×]/g, 'x').replace(/\s+/g, '') || 'auto')}
              aria-label="自定义尺寸"
              aria-invalid={!validSize(value, protocol, modelId)}
              placeholder={modelId === U16 ? '自定义尺寸，如 2048x1536' : '自定义尺寸，如 1536x864'}
              spellCheck={false}
              className="field px-3 py-2 font-mono text-[14.5px]"
            />
          )}
          {field.custom && !validSize(value, protocol, modelId) && (
            <p className="text-sm text-err">
              {modelId === U16 ? '宽高须为 512 至 4096 内的 32 倍数，长边最多为短边的 3 倍' : '宽高须为 16 的正整数倍'}
            </p>
          )}
        </div>
      )}
      {field.type === 'count' && <CountStepper value={value} max={field.max || 1} onChange={onChange} />}
    </div>
  );
}

/** 右侧参数抽屉：按当前渠道的协议渲染对应表单 */
export default function ParamsDrawer() {
  const open = useStore((s) => s.paramsOpen);
  const setParamsOpen = useStore((s) => s.setParamsOpen);
  const setSettingsOpen = useStore((s) => s.setSettingsOpen);
  const managed = useStore((s) => s.managed);
  const modelId = useStore(selectedModel);
  const params = useStore(currentParams);
  const setParam = useStore((s) => s.setParam);
  const resetParams = useStore((s) => s.resetParams);

  const channel = useStore(channelOf);
  const protocol = channel?.protocol || 'openai-images';
  const schema = fieldsFor(protocol, modelId);
  const current = resolveParams(protocol, modelId, params);
  const model = modelById(channel, modelId);

  const ratios = useMemo(() => RATIOS.filter((r) => !r.extended || model?.extendedRatios), [model]);

  return (
    <aside
      aria-label="生成参数"
      aria-hidden={!open}
      className={`sheet fixed bottom-[164px] right-3 top-[84px] z-40 w-[min(360px,calc(100vw-24px))] sm:right-4 ${
        open ? 'sheet-in' : 'sheet-out'
      }`}
    >
      <div className="shell h-full">
        <div className="core-solid flex h-full flex-col overflow-hidden">
          <header className="flex items-center gap-2 border-b border-hairline px-4 py-3.5">
            <span className="shrink-0 whitespace-nowrap text-[16px] font-semibold text-ink">生成参数</span>
            <span className="eyebrow min-w-0 truncate whitespace-nowrap">{PROTOCOL_INFO[protocol]?.name}</span>
            <button
              type="button"
              onClick={() => resetParams(protocol)}
              title="恢复默认"
              className="ml-auto grid size-7 shrink-0 place-items-center rounded-full text-ink-3 transition-colors hover:bg-shell hover:text-ink"
            >
              <ArrowCounterClockwise size={13} weight="light" />
            </button>
            <button
              type="button"
              onClick={() => setParamsOpen(false)}
              aria-label="关闭参数"
              className="grid size-7 shrink-0 place-items-center rounded-full text-ink-3 transition-colors hover:bg-shell hover:text-ink"
            >
              <X size={13} weight="light" />
            </button>
          </header>

          <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-4 py-4">
            <div className="rounded-[16px] border border-hairline bg-surface-2 px-3 py-2.5">
              <span className="block text-[13.5px] text-ink-3">当前模型</span>
              <span className="mt-0.5 block truncate text-[15.5px] font-medium text-ink">
                {model?.name || modelId || '未选择'}
              </span>
              <span className="mt-0.5 block truncate font-mono text-[13px] text-ink-3">{modelId}</span>
            </div>

            {schema.map((field) => (
              <Field
                key={field.key}
                field={field}
                value={current[field.key]}
                extra={ratios}
                modelId={modelId}
                protocol={protocol}
                onChange={(v) => setParam(protocol, field.key, v)}
              />
            ))}

            {schema.length <= 1 && (
              <p className="text-[14.5px] leading-relaxed text-ink-3">
                这个协议没有可调参数，尺寸与风格请直接写进 Prompt。
              </p>
            )}
          </div>

          {!managed && (
            <footer className="border-t border-hairline px-4 py-3">
              <button
                type="button"
                onClick={() => setSettingsOpen(true)}
                className="pill w-full justify-center px-3 py-2 text-[14.5px] font-medium"
              >
                <Key size={13} weight="light" />
                接入设置（API Key / Base URL）
              </button>
            </footer>
          )}
        </div>
      </div>
    </aside>
  );
}
