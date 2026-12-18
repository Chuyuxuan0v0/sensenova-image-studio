import { useEffect, useRef } from 'react';
import { Plus } from '@phosphor-icons/react';
import { useStore } from '../../store.js';

function status(channel, config) {
  if (config?.disabled) return ['已停用', 'bg-ink-3'];
  if (!config?.apiKey?.trim()) return ['未配置 Key', 'bg-warn'];
  if (!config.baseUrl?.trim() && !channel.baseUrl) return ['缺少地址', 'bg-warn'];
  return ['已配置', 'bg-ok'];
}

export default function ProviderList({ selected, onSelect, onAdd }) {
  const channels = useStore((s) => s.channels);
  const active = useStore((s) => s.activeChannel);
  const configs = useStore((s) => s.channelConfigs);
  const current = useRef(null);
  useEffect(() => {
    current.current?.scrollIntoView({ block: 'nearest' });
  }, [selected]);

  return (
    <nav
      aria-label="渠道列表"
      className="flex shrink-0 gap-2 border-hairline bg-surface-2/60 p-3 max-md:border-b md:w-[234px] md:flex-col md:border-r"
    >
      <div className="hidden h-9 items-center gap-2 px-2 text-ink-2 md:flex">
        渠道
        <span className="font-mono text-xs">{channels.length}</span>
      </div>
      <select
        aria-label="编辑渠道"
        className="field min-w-0 flex-1 px-2 md:hidden"
        value={selected || ''}
        onChange={(e) => onSelect(e.target.value)}
      >
        {!selected && <option value="">新建渠道</option>}
        {channels.map((c) => (
          <option key={c.id} value={c.id}>
            {c.name} · {status(c, configs[c.id])[0]}
            {c.id === active && ' · 当前'}
          </option>
        ))}
      </select>
      <div className="hidden min-h-0 flex-1 space-y-1 overflow-y-auto p-1 md:block">
        {channels.map((c) => {
          const [label, color] = status(c, configs[c.id]);
          const editing = c.id === selected;
          return (
            <button
              key={c.id}
              ref={editing ? current : null}
              type="button"
              onClick={() => onSelect(c.id)}
              aria-pressed={editing}
              title={c.name}
              className={`flex w-full items-center gap-2.5 rounded-lg px-2 py-2.5 text-left transition-colors ${editing ? 'bg-accent-soft' : 'hover:bg-shell'}`}
            >
              <span
                className={`grid size-8 shrink-0 place-items-center rounded-lg border border-hairline bg-surface font-mono text-xs font-semibold ${editing ? 'text-accent' : 'text-ink-2'}`}
              >
                {c.badge}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium">{c.name}</span>
                <span className="mt-0.5 flex items-center gap-1.5 text-xs text-ink-2">
                  <span className={`size-1.5 rounded-full ${color}`} />
                  {label}
                  {c.id === active && <span className="text-accent">· 当前</span>}
                </span>
              </span>
            </button>
          );
        })}
      </div>
      <button type="button" onClick={onAdd} className="pill h-9 shrink-0 justify-center px-3 font-medium">
        <Plus size={15} weight="bold" className="text-accent" />
        新建渠道
      </button>
    </nav>
  );
}
