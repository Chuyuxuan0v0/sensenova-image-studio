import { useEffect, useRef, useState } from 'react';
import { CaretDown, Check, Key, X } from '@phosphor-icons/react';
import { useStore } from '../store.js';
import { CHANNELS, PROTOCOL_INFO, channelById } from '../catalog.js';
import { modelLabel } from './ImageNode.jsx';

/**
 * 模型选择器：从命令栏弹出。
 * 上半是渠道（各自带 Key 与 Base URL），下半是该渠道下的模型。
 */
export default function ModelPicker({ onClose }) {
  const activeChannel = useStore((s) => s.activeChannel);
  const setActiveChannel = useStore((s) => s.setActiveChannel);
  const modelByChannel = useStore((s) => s.modelByChannel);
  const setModel = useStore((s) => s.setModel);
  const channelConfigs = useStore((s) => s.channelConfigs);
  const setChannelConfig = useStore((s) => s.setChannelConfig);
  const setSettingsOpen = useStore((s) => s.setSettingsOpen);

  const [tab, setTab] = useState(activeChannel);
  const channel = channelById(tab) || CHANNELS[0];
  const cfg = channelConfigs[channel.id] || {};
  const currentModel = modelByChannel[channel.id] || channel.models[0]?.id;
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

  const hasKey = (id) => Boolean(channelConfigs[id]?.apiKey?.trim());

  return (
    <div
      ref={ref}
      role="dialog"
      aria-label="选择模型"
      className="animate-rise absolute bottom-[calc(100%+14px)] left-0 z-40 w-[min(92vw,560px)] origin-bottom-left"
    >
      <div className="shell">
        <div className="core-solid overflow-hidden">
          <div className="flex items-center gap-2 border-b border-hairline px-4 py-3">
            <span className="text-[15px] font-semibold text-ink">选择模型</span>
            <span className="text-[14px] text-ink-3">渠道决定用哪套协议与 Key</span>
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
          <div className="flex flex-wrap gap-1.5 border-b border-hairline px-3 py-2.5">
            {CHANNELS.map((c) => {
              const active = c.id === tab;
              return (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => setTab(c.id)}
                  className={[
                    'flex shrink-0 items-center gap-2 rounded-full border px-3 py-1.5 text-[14.5px] transition-all duration-300 ease-[var(--ease-spring)]',
                    active
                      ? 'border-accent/50 bg-accent-soft text-ink'
                      : 'border-hairline text-ink-2 hover:border-hairline-2 hover:text-ink',
                  ].join(' ')}
                >
                  <span className="font-mono text-[12.5px] font-semibold tracking-wider text-ink-3">{c.badge}</span>
                  <span className="font-medium">{c.name}</span>
                  <span
                    className={`size-1.5 rounded-full ${hasKey(c.id) ? 'bg-ok' : 'bg-warn'}`}
                    title={hasKey(c.id) ? '已配置 Key' : '未配置 Key'}
                  />
                </button>
              );
            })}
          </div>

          {/* 模型 */}
          <div className="max-h-[min(300px,38vh)] overflow-y-auto p-2">
            {channel.models.map((m) => {
              const selected = m.id === currentModel && !cfg.customModel;
              return (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => {
                    setActiveChannel(channel.id);
                    setModel(channel.id, m.id);
                    setChannelConfig(channel.id, { customModel: '' });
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
                      <span className="truncate font-mono text-[13px] text-ink-3">{m.id}</span>
                    </span>
                    {m.desc && <span className="mt-0.5 block text-[14px] text-ink-3">{m.desc}</span>}
                  </span>
                </button>
              );
            })}
          </div>

          {/* 自定义模型 ID + 接入 */}
          <div className="space-y-2.5 border-t border-hairline px-4 py-3">
            <label className="block">
              <span className="mb-1.5 flex items-baseline justify-between">
                <span className="text-[14px] font-medium text-ink-2">自定义模型 ID</span>
                <span className="text-[13px] text-ink-3">填了就优先用它</span>
              </span>
              <input
                type="text"
                value={cfg.customModel || ''}
                onChange={(e) => {
                  setActiveChannel(channel.id);
                  setChannelConfig(channel.id, { customModel: e.target.value });
                }}
                placeholder={`例如 ${channel.models[0]?.id || 'model-id'}`}
                spellCheck={false}
                className="field px-3 py-2 font-mono text-[14.5px]"
              />
            </label>

            <div className="flex items-center gap-2">
              <span className="min-w-0 flex-1 truncate text-[13.5px] text-ink-3">
                {PROTOCOL_INFO[channel.protocol]?.name} · {channel.note}
              </span>
              <button
                type="button"
                onClick={() => {
                  setActiveChannel(channel.id);
                  onClose();
                  setSettingsOpen(true);
                }}
                className="pill shrink-0 px-3 py-1.5 text-[14px] font-medium"
              >
                <Key size={12} weight="light" />
                {hasKey(channel.id) ? '修改 Key' : '配置 Key'}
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
  const channel = channelById(activeChannel) || CHANNELS[0];
  const cfg = channelConfigs[channel.id] || {};
  const modelId = (cfg.customModel || '').trim() || modelByChannel[channel.id] || channel.models[0]?.id;
  const hasKey = Boolean(cfg.apiKey?.trim());

  return (
    <button
      type="button"
      onClick={onOpen}
      aria-expanded={open}
      className="pill max-w-[230px] px-3 py-2 text-[14.5px] font-medium"
      title={`${channel.name} · ${modelId}`}
    >
      <span className="grid size-5 shrink-0 place-items-center rounded-full bg-accent-soft font-mono text-[11.5px] font-semibold tracking-wider text-accent">
        {channel.badge}
      </span>
      <span className="truncate text-ink">{modelLabel(modelId) || modelId}</span>
      {!hasKey && <span className="size-1.5 shrink-0 rounded-full bg-warn" title="未配置 API Key" />}
      <CaretDown
        size={11}
        weight="light"
        className={`shrink-0 text-ink-3 transition-transform duration-300 ${open ? 'rotate-180' : ''}`}
      />
    </button>
  );
}
