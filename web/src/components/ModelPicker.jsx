import { useEffect, useRef, useState } from 'react';
import { CaretDown, Check, Key, X, MagnifyingGlass, Plus } from '@phosphor-icons/react';
import { channelOf, readiness } from '../features/settings/slice.js';
import { useStore } from '../store.js';
import { PROTOCOL_INFO, modelLabel } from '../catalog.js';

/**
 * 模型选择器：从命令栏弹出。
 * 上半是渠道（各自带 Key 与 Base URL），下半是该渠道下的模型。
 */
export default function ModelPicker({ onClose }) {
  const activeChannel = useStore((s) => s.activeChannel);
  const selectModel = useStore((s) => s.selectModel);
  const channels = useStore((s) => s.channels).filter((c) => !c.disabled);
  const modelByChannel = useStore((s) => s.modelByChannel);

  const channelConfigs = useStore((s) => s.channelConfigs);
  const managed = useStore((s) => s.managed);

  const setSettingsOpen = useStore((s) => s.setSettingsOpen);

  const [tab, setTab] = useState(activeChannel);
  const [search, setSearch] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const channel = channels.find((c) => c.id === tab) || channels[0];

  const currentModel = channel ? modelByChannel[channel.id] || channel.models[0]?.id : '';
  const query = search.trim().toLowerCase();
  const matches = channel
    ? channel.models.filter((m) => [m.id, m.name].some((text) => text.toLowerCase().includes(query)))
    : [];
  const canAdd =
    !managed && Boolean(channel) && Boolean(search.trim()) && !channel.models.some((m) => m.id === search.trim());
  async function addModel() {
    const model = search.trim();
    if (!channel || !canAdd || saving) return;
    setSaving(true);
    try {
      const cfg = channelConfigs[channel.id];
      await useStore
        .getState()
        .saveProvider(channel.id, { ...cfg, customModels: [...cfg.customModels, model] }, model, true);
      onClose();
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  }
  const ref = useRef(null);

  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && onClose();
    const onDown = (e) => {
      if (ref.current && !ref.current.contains(e.target)) onClose();
    };
    document.addEventListener('keydown', onKey);
    // 延后一帧再监听，避免触发打开的那次点击立刻关掉面板
    const t = setTimeout(() => document.addEventListener('mousedown', onDown), 0);
    return () => {
      clearTimeout(t);
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('mousedown', onDown);
    };
  }, [onClose]);

  if (!channel) return null;

  const ready = (c) => !readiness(c, channelConfigs[c.id], managed);

  return (
    <div
      ref={ref}
      role="dialog"
      aria-label="选择模型"
      className="animate-rise absolute bottom-[calc(100%+14px)] left-0 z-40 w-[min(92vw,560px)] origin-bottom-left"
    >
      <div className="shell">
        <div className="core-solid max-h-[calc(100dvh-205px)] overflow-y-auto">
          <div className="flex items-center gap-2 border-b border-hairline px-4 py-3">
            <span className="text-[15px] font-semibold text-ink">选择模型</span>
            <button
              type="button"
              onClick={onClose}
              aria-label="关闭"
              className="ml-auto grid size-7 place-items-center rounded-full text-ink-3 transition-colors hover:bg-shell hover:text-ink"
            >
              <X size={13} weight="light" />
            </button>
          </div>

          {/* 渠道 */}
          <div className="flex max-h-32 flex-wrap gap-1.5 overflow-y-auto border-b border-hairline px-3 py-2.5">
            {channels.map((c) => {
              const active = c.id === tab;
              return (
                <button
                  key={c.id}
                  type="button"
                  disabled={saving}
                  onClick={() => {
                    setTab(c.id);
                    setSearch('');
                    setError('');
                  }}
                  className={[
                    'flex max-w-full shrink-0 items-center gap-2 rounded-full border px-3 py-1.5 text-[14.5px] transition-all duration-300 ease-[var(--ease-spring)]',
                    active
                      ? 'border-accent/50 bg-accent-soft text-ink'
                      : 'border-hairline text-ink-2 hover:border-hairline-2 hover:text-ink',
                  ].join(' ')}
                >
                  <span className="font-mono text-[12.5px] font-semibold tracking-wider text-ink-3">{c.badge}</span>
                  <span className="truncate font-medium">{c.name}</span>
                  <span
                    className={`size-1.5 rounded-full ${ready(c) ? 'bg-ok' : 'bg-warn'}`}
                    title={ready(c) ? '已配置' : '缺少 ' + readiness(c, channelConfigs[c.id], managed)}
                  />
                </button>
              );
            })}
          </div>

          {/* 模型 */}
          <div className="mx-3 mt-2 flex items-center gap-2 rounded-lg border border-hairline px-3 py-2 text-sm">
            <MagnifyingGlass className="shrink-0 text-ink-3" size={16} />
            <input
              value={search}
              maxLength={200}
              disabled={saving}
              spellCheck={false}
              onChange={(e) => {
                setSearch(e.target.value);
                setError('');
              }}
              aria-label="搜索或添加模型"
              placeholder={managed ? '搜索模型' : '搜索模型或输入自定义模型 ID'}
              className="min-w-0 flex-1 bg-transparent outline-none"
            />
            {canAdd && (
              <button
                type="button"
                className="inline-flex shrink-0 items-center gap-1 text-accent"
                onClick={addModel}
                disabled={saving}
              >
                <Plus size={14} />
                {saving ? '保存中' : '添加并使用'}
              </button>
            )}
          </div>
          {error && (
            <p role="alert" className="px-4 pt-2 text-sm text-err">
              {error}
            </p>
          )}
          <div className="max-h-[min(300px,38vh)] overflow-y-auto p-2">
            {matches.map((m) => {
              const selected = m.id === currentModel && tab === activeChannel;
              return (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => {
                    selectModel(channel.id, m.id);
                    onClose();
                  }}
                  className={[
                    'flex w-full items-start gap-3 rounded-[16px] px-3 py-2.5 text-left transition-colors duration-300',
                    selected ? 'bg-accent-soft' : 'hover:bg-shell',
                  ].join(' ')}
                >
                  <span className="mt-0.5 grid size-4 shrink-0 place-items-center">
                    {selected ? <Check size={13} weight="bold" className="text-accent" /> : null}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex items-baseline gap-2">
                      <span className="truncate text-[15.5px] font-medium text-ink">{m.name}</span>
                      {m.name !== m.id && <span className="truncate font-mono text-[13px] text-ink-3">{m.id}</span>}
                    </span>
                    {m.desc && <span className="mt-0.5 block text-[14px] text-ink-3">{m.desc}</span>}
                  </span>
                </button>
              );
            })}
          </div>

          {/* 自定义模型 ID + 接入 */}
          <div className="space-y-2.5 border-t border-hairline px-4 py-3">
            <div className="flex items-center gap-2">
              <span className="min-w-0 flex-1 truncate text-[13.5px] text-ink-3">
                {PROTOCOL_INFO[channel.protocol]?.name} · {channel.note}
              </span>
              <button
                type="button"
                onClick={() => {
                  onClose();
                  setSettingsOpen(true, channel.id);
                }}
                className="pill shrink-0 px-3 py-1.5 text-[14px] font-medium"
              >
                <Key size={12} weight="light" />
                {ready(channel) ? '管理渠道与模型' : '配置 ' + readiness(channel, channelConfigs[channel.id], managed)}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

/** 命令栏里的模型药丸 */
export function ModelButton({ onOpen, open }) {
  const activeChannel = useStore((s) => s.activeChannel);
  const modelByChannel = useStore((s) => s.modelByChannel);
  const channelConfigs = useStore((s) => s.channelConfigs);
  const managed = useStore((s) => s.managed);
  const channel = useStore(channelOf);
  if (!channel) return null;
  const cfg = channelConfigs[channel.id] || {};
  const modelId = modelByChannel[activeChannel];
  const missing = readiness(channel, cfg, managed);

  return (
    <button
      type="button"
      onClick={onOpen}
      aria-expanded={open}
      className="pill max-w-[230px] min-w-0 shrink-0 whitespace-nowrap px-3 py-2 text-[14.5px] font-medium"
      title={`${channel.name} · ${modelId}`}
    >
      <span className="inline-flex h-5 min-w-5 shrink-0 items-center justify-center whitespace-nowrap rounded-full bg-accent-soft px-1.5 font-mono text-[11.5px] font-semibold tracking-wider text-accent">
        {channel.badge}
      </span>
      <span className="truncate text-ink">{modelLabel(modelId) || modelId}</span>
      {missing && <span className="size-1.5 shrink-0 rounded-full bg-warn" title={'缺少 ' + missing} />}
      <CaretDown
        size={11}
        weight="light"
        className={`shrink-0 text-ink-3 transition-transform duration-300 ${open ? 'rotate-180' : ''}`}
      />
    </button>
  );
}
