import { useEffect, useRef, useState } from 'react';
import { ArrowSquareOut, Copy, Eye, EyeSlash, LockSimple, Trash } from '@phosphor-icons/react';
import { Dialog, Switch } from 'radix-ui';
import { CHANNELS, modelsForProtocol, PROTOCOL_INFO } from '../../catalog.js';
import ModelDiscovery from './ModelDiscovery.jsx';

const input = 'field h-10 min-w-0 px-3';
const label = 'mb-1.5 flex items-center justify-between text-ink-2';
const tool = 'grid size-8 place-items-center rounded-full text-ink-2 transition-colors hover:bg-shell hover:text-ink';

export default function ProviderEditor({
  channel,
  draft,
  dirty,
  error,
  onChange,
  onSave,
  onError,
  onDuplicate,
  onDelete,
}) {
  const [show, setShow] = useState(false);
  const name = useRef(null);
  const apiKey = useRef(null);
  const baseUrl = useRef(null);
  const builtin = CHANNELS.find((c) => c.id === draft.id);
  const presets = builtin?.models || modelsForProtocol(draft.protocol);
  const presetIds = new Set(presets.map((model) => model.id));
  const customModels = [...new Set(draft.modelText.split(/\r?\n/).map((id) => id.trim()))].filter(
    (id) => id && !presetIds.has(id),
  );
  const modelId =
    presetIds.has(draft.modelId) || customModels.includes(draft.modelId)
      ? draft.modelId
      : presets[0]?.id || customModels[0] || '';
  const title = channel?.name || '新建渠道';

  useEffect(() => {
    const target = !name.current.value.trim()
      ? name
      : !apiKey.current.value.trim()
        ? apiKey
        : !baseUrl.current.value.trim()
          ? baseUrl
          : apiKey;
    target.current.focus();
  }, []);

  function submit(activate) {
    if (!draft.name.trim()) {
      name.current.focus();
      return onError('请填写渠道名称');
    }
    if (activate && !draft.apiKey.trim()) {
      apiKey.current.focus();
      return onError('请填写 API Key');
    }
    if (activate && !draft.baseUrl.trim()) {
      baseUrl.current.focus();
      return onError('请填写 Base URL');
    }
    setShow(false);
    onSave(customModels, modelId, activate);
  }

  return (
    <section
      data-channel-id={draft.id || 'new'}
      data-needs-base-url={!channel?.baseUrl}
      className="flex min-h-0 min-w-0 flex-1 flex-col"
    >
      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-4 py-3 sm:px-6 sm:py-4">
        <header className="flex items-center gap-1">
          <h3 className="mr-auto truncate text-base font-semibold" title={title}>
            {title}
          </h3>
          {channel && (
            <button
              type="button"
              className={tool}
              onClick={onDuplicate}
              aria-label="复制渠道"
              title="复制渠道，不含 API Key"
            >
              <Copy size={17} />
            </button>
          )}
          {channel?.custom && (
            <button
              type="button"
              className={`${tool} hover:text-err`}
              onClick={onDelete}
              aria-label="删除渠道"
              title="删除渠道"
            >
              <Trash size={17} />
            </button>
          )}
          <label className="ml-2 flex shrink-0 items-center gap-2 border-l border-hairline pl-3 text-ink-2">
            {draft.disabled ? '已停用' : '已启用'}
            <Switch.Root
              aria-label="启用渠道"
              checked={!draft.disabled}
              onCheckedChange={(enabled) => onChange({ disabled: !enabled })}
              className="flex h-5 w-9 items-center rounded-full bg-hairline-2 transition-colors data-[state=checked]:bg-accent"
            >
              <Switch.Thumb className="block size-4 translate-x-0.5 rounded-full bg-white shadow transition-transform data-[state=checked]:translate-x-[18px]" />
            </Switch.Root>
          </label>
        </header>
        <div className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2">
          <label className="min-w-0">
            <span className={label}>渠道名称</span>
            <input
              ref={name}
              className={input}
              value={draft.name}
              onChange={(e) => onChange({ name: e.target.value })}
              maxLength={80}
              autoComplete="off"
              placeholder="例如 工作室中转"
            />
          </label>
          <label className="min-w-0">
            <span className={label}>接入协议 {builtin && <LockSimple size={14} title="内置渠道协议固定" />}</span>
            <select
              disabled={Boolean(builtin)}
              className={`${input} disabled:cursor-not-allowed disabled:text-ink-2`}
              value={draft.protocol}
              onChange={(e) => {
                const protocol = e.target.value;
                onChange({ protocol, modelId: modelsForProtocol(protocol)[0]?.id });
              }}
            >
              {Object.entries(PROTOCOL_INFO).map(([id, info]) => (
                <option key={id} value={id}>
                  {info.name}
                </option>
              ))}
            </select>
          </label>
        </div>

        <div>
          <div className={label}>
            <label htmlFor="provider-api-key">API Key</label>
            {builtin?.keyUrl && (
              <a
                href={builtin.keyUrl}
                target="_blank"
                rel="noreferrer"
                className="flex items-center gap-1 text-xs hover:text-accent"
              >
                获取密钥 <ArrowSquareOut size={13} />
              </a>
            )}
          </div>
          <div className="relative">
            <input
              ref={apiKey}
              id="provider-api-key"
              aria-label={`${title} API Key`}
              type={show ? 'text' : 'password'}
              className={`${input} pr-11 font-mono`}
              autoComplete="off"
              spellCheck={false}
              placeholder={channel?.keyPlaceholder || 'sk-...'}
              value={draft.apiKey}
              onChange={(e) => onChange({ apiKey: e.target.value })}
            />
            <button
              type="button"
              aria-label={show ? '隐藏 Key' : '显示 Key'}
              title={show ? '隐藏 Key' : '显示 Key'}
              onClick={() => setShow(!show)}
              className={`${tool} absolute right-1.5 top-1`}
            >
              {show ? <EyeSlash size={17} /> : <Eye size={17} />}
            </button>
          </div>
        </div>
        <div>
          <div className={label}>
            <label htmlFor="provider-base-url">Base URL</label>
            {builtin?.baseUrl && draft.baseUrl !== builtin.baseUrl && (
              <button
                type="button"
                className="text-xs hover:text-accent"
                onClick={() => onChange({ baseUrl: builtin.baseUrl })}
              >
                恢复默认
              </button>
            )}
          </div>
          <input
            ref={baseUrl}
            id="provider-base-url"
            aria-label={`${title} Base URL`}
            className={`${input} font-mono`}
            value={draft.baseUrl}
            onChange={(e) => onChange({ baseUrl: e.target.value })}
            placeholder={
              channel?.basePlaceholder ||
              channel?.baseUrl ||
              (draft.protocol.startsWith('gemini') ? 'https://example.com' : 'https://example.com/v1')
            }
            spellCheck={false}
            autoComplete="off"
            maxLength={2048}
          />
        </div>

        <div className="space-y-3 border-t border-hairline pt-4">
          <ModelDiscovery
            draft={draft}
            models={new Set([...presetIds, ...customModels])}
            onAdd={(id) => onChange({ modelText: [...customModels, id].join('\n'), modelId: id })}
          />
          <label className="block min-w-0">
            <span className={label}>默认模型</span>
            <select className={input} value={modelId} onChange={(e) => onChange({ modelId: e.target.value })}>
              {customModels.map((id) => (
                <option key={id} value={id}>
                  {id}
                </option>
              ))}
              {presets.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name} · {m.id}
                </option>
              ))}
            </select>
          </label>
          <label className="block">
            <span className={label}>
              自定义模型 ID <span className="text-xs">每行一个 · {customModels.length}/500</span>
            </span>
            <textarea
              className="field block min-h-16 resize-y px-3 py-2 font-mono"
              value={draft.modelText}
              onChange={(e) => onChange({ modelText: e.target.value })}
              placeholder="model-id"
              spellCheck={false}
              rows={2}
            />
          </label>
        </div>
        <Dialog.Description className="flex items-start gap-1.5 text-xs leading-5 text-ink-2">
          <LockSimple className="mt-0.5 shrink-0" size={15} />
          API Key 仅保存在当前浏览器，导出配置不含密钥。
        </Dialog.Description>
      </div>

      <footer className="shrink-0 border-t border-hairline px-4 py-3 sm:px-6">
        {error && (
          <p role="alert" className="mb-2 max-h-16 overflow-auto break-words text-err">
            {error}
          </p>
        )}
        <div className="flex items-center justify-end gap-2">
          {dirty && <span className="mr-auto truncate text-xs text-ink-2">未保存</span>}
          <button type="button" className="pill h-9 shrink-0 px-4" onClick={() => submit(false)}>
            保存
          </button>
          <button
            type="button"
            disabled={draft.disabled}
            className="btn-primary h-9 shrink-0 px-4"
            onClick={() => submit(true)}
          >
            保存并使用
          </button>
        </div>
      </footer>
    </section>
  );
}
