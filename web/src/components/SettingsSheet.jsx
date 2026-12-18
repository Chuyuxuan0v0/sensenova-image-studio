import { useEffect, useRef, useState } from 'react';
import { ArrowSquareOut, Eye, EyeSlash, X, CheckCircle, WarningCircle } from '@phosphor-icons/react';
import { useStore } from '../store.js';
import { CHANNELS, PROTOCOL_INFO } from '../catalog.js';

// 选择器必须返回稳定引用：不能在选择器里 || {}，否则每次快照都是新对象，zustand 会陷入死循环
const EMPTY_CONFIG = Object.freeze({});

function ChannelCard({ channel, cardRef }) {
  const cfg = useStore((s) => s.channelConfigs[channel.id]) || EMPTY_CONFIG;
  const setChannelConfig = useStore((s) => s.setChannelConfig);
  const activeChannel = useStore((s) => s.activeChannel);
  const setActiveChannel = useStore((s) => s.setActiveChannel);
  const [show, setShow] = useState(false);

  const hasKey = Boolean(cfg.apiKey?.trim());
  const baseValue = cfg.baseUrl ?? channel.baseUrl ?? '';
  const needsBaseUrl = !channel.baseUrl;
  const hasBaseUrl = Boolean(baseValue.trim());
  const isActive = activeChannel === channel.id;

  return (
    <section
      ref={cardRef}
      data-channel-id={channel.id}
      data-needs-base-url={needsBaseUrl ? 'true' : 'false'}
      className={[
        'rounded-[18px] border p-3.5 transition-colors duration-300',
        isActive ? 'border-accent/40 bg-accent-soft/40' : 'border-hairline bg-surface-2',
      ].join(' ')}
    >
      <header className="flex items-center gap-2">
        <span className="grid size-6 shrink-0 place-items-center rounded-full bg-accent-soft font-mono text-[12px] font-semibold tracking-wider text-accent">
          {channel.badge}
        </span>
        <button
          type="button"
          onClick={() => setActiveChannel(channel.id)}
          className="min-w-0 flex-1 text-left"
          title="设为当前渠道"
        >
          <span className="block truncate text-[15.5px] font-medium text-ink">{channel.name}</span>
          <span className="block truncate text-[13.5px] text-ink-3">
            {PROTOCOL_INFO[channel.protocol]?.name} · {channel.note}
          </span>
        </button>
        {hasKey && (!needsBaseUrl || hasBaseUrl) ? (
          <CheckCircle size={15} weight="light" className="shrink-0 text-ok" title="已配置" />
        ) : (
          <WarningCircle
            size={15}
            weight="light"
            className="shrink-0 text-warn"
            title={!hasKey ? '未配置 Key' : '还需要 Base URL'}
          />
        )}
      </header>

      <div className="mt-3 space-y-2.5">
        <label className="block">
          <span className="mb-1 flex items-baseline justify-between">
            <span className="text-[14px] font-medium text-ink-2">API Key</span>
            {channel.keyUrl && (
              <a
                href={channel.keyUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 text-[13.5px] text-ink-3 transition-colors hover:text-accent"
              >
                去获取
                <ArrowSquareOut size={10} weight="light" />
              </a>
            )}
          </span>
          <div className="relative">
            <input
              aria-label={`${channel.name} API Key`}
              type={show ? 'text' : 'password'}
              value={cfg.apiKey || ''}
              onChange={(e) => setChannelConfig(channel.id, { apiKey: e.target.value })}
              placeholder={channel.keyPlaceholder || 'sk-...'}
              autoComplete="off"
              spellCheck={false}
              className="field px-3 py-2 pr-9 font-mono text-[14.5px]"
            />
            <button
              type="button"
              aria-label={show ? '隐藏 Key' : '显示 Key'}
              onClick={() => setShow((v) => !v)}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-ink-3 transition-colors hover:text-ink-2"
            >
              {show ? <EyeSlash size={14} weight="light" /> : <Eye size={14} weight="light" />}
            </button>
          </div>
        </label>

        <label className="block">
          <span className="mb-1 flex items-baseline justify-between">
            <span className="text-[14px] font-medium text-ink-2">Base URL</span>
            {channel.baseUrl && cfg.baseUrl && cfg.baseUrl !== channel.baseUrl && (
              <button
                type="button"
                onClick={() => setChannelConfig(channel.id, { baseUrl: '' })}
                className="text-[13.5px] text-ink-3 transition-colors hover:text-accent"
              >
                恢复默认
              </button>
            )}
          </span>
          <input
            aria-label={`${channel.name} Base URL`}
            type="text"
            value={baseValue}
            onChange={(e) => setChannelConfig(channel.id, { baseUrl: e.target.value })}
            placeholder={channel.basePlaceholder || channel.baseUrl || 'https://...'}
            spellCheck={false}
            className="field px-3 py-2 font-mono text-[14.5px]"
          />
        </label>
      </div>
    </section>
  );
}

/** 接入设置：每个渠道的 API Key 与 Base URL */
export default function SettingsSheet() {
  const open = useStore((s) => s.settingsOpen);
  const setSettingsOpen = useStore((s) => s.setSettingsOpen);
  const activeChannel = useStore((s) => s.activeChannel);
  const cardRefs = useRef({});

  useEffect(() => {
    if (!open) return;
    const card = cardRefs.current[activeChannel];
    if (!card) return;
    const timer = setTimeout(() => {
      card.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      const key = card.querySelector('input[aria-label$="API Key"]');
      const base = card.querySelector('input[aria-label$="Base URL"]');
      const target = key?.value.trim() && card.dataset.needsBaseUrl === 'true' ? base : key;
      target?.focus({ preventScroll: true });
    }, 0);
    return () => clearTimeout(timer);
  }, [open, activeChannel]);

  return (
    <aside
      aria-label="接入设置"
      aria-hidden={!open}
      className={`sheet fixed bottom-3 right-3 top-3 z-40 w-[min(94vw,400px)] sm:bottom-4 sm:right-4 sm:top-4 ${
        open ? 'sheet-in' : 'sheet-out'
      }`}
    >
      <div className="shell h-full">
        <div className="core-solid flex h-full flex-col overflow-hidden">
          <header className="flex items-center gap-2 border-b border-hairline px-4 py-3.5">
            <span className="text-[16px] font-semibold text-ink">接入设置</span>
            <button
              type="button"
              onClick={() => setSettingsOpen(false)}
              aria-label="关闭设置"
              className="ml-auto grid size-7 place-items-center rounded-full text-ink-3 transition-colors hover:bg-shell hover:text-ink"
            >
              <X size={13} weight="light" />
            </button>
          </header>

          <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-4 py-4">
            <p className="rounded-[14px] border border-hairline bg-surface-2 px-3 py-2.5 text-[14px] leading-relaxed text-ink-3">
              Key 只保存在这台电脑的浏览器里（localStorage），不会写进服务端文件。生成时由本机服务带着 Key 转发给上游。
            </p>

            {CHANNELS.map((c) => (
              <ChannelCard
                key={c.id}
                channel={c}
                cardRef={(el) => {
                  cardRefs.current[c.id] = el;
                }}
              />
            ))}
          </div>
        </div>
      </div>
    </aside>
  );
}
