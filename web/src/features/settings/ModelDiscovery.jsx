import { useEffect, useRef, useState } from 'react';
import { CircleNotch, PlugsConnected } from '@phosphor-icons/react';
import { fetchProviderModels } from '../../api.js';

const supported = new Set(['openai-images', 'openai-chat', 'gemini-generatecontent', 'gemini-interactions']);

export default function ModelDiscovery({ draft, models, onAdd }) {
  const { protocol, apiKey, baseUrl } = draft;
  const [result, setResult] = useState(null);
  const request = useRef(0);

  useEffect(() => {
    request.current++;
    setResult(null);
  }, [protocol, apiKey, baseUrl]);

  async function test() {
    const id = ++request.current;
    setResult({ busy: true });
    try {
      const ids = await fetchProviderModels({ protocol, apiKey: apiKey.trim(), baseUrl: baseUrl.trim() });
      if (request.current === id) setResult({ ids });
    } catch (err) {
      if (request.current === id) setResult({ error: err.message || '连接失败' });
    }
  }

  return (
    <div aria-live="polite">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h4 className="text-[15px] font-semibold">模型</h4>
        {supported.has(protocol) && (
          <button
            type="button"
            className="pill h-8 px-3 text-[13px] disabled:cursor-not-allowed disabled:opacity-60"
            title="只读取模型列表，不生成图片"
            disabled={result?.busy || !apiKey.trim() || !baseUrl.trim()}
            onClick={test}
          >
            {result?.busy ? <CircleNotch className="animate-spin" size={15} /> : <PlugsConnected size={15} />}
            {result?.busy ? '正在获取模型' : '测试连接并获取模型'}
          </button>
        )}
      </div>
      {result?.error && (
        <p role="alert" className="mt-2 break-words text-err">
          {result.error}
        </p>
      )}
      {result?.ids && (
        <div className="mt-2 space-y-2">
          <p className="text-[13px] text-ink-2">
            连接成功，返回 {result.ids.length} 个模型。模型列表可能包含非生图模型。
          </p>
          {result.ids.length > 0 && (
            <select
              aria-label="从服务端添加模型"
              className="field h-9 min-w-0 px-2"
              value=""
              onChange={(event) => onAdd(event.target.value)}
            >
              <option value="" disabled>
                添加模型并设为默认
              </option>
              {result.ids.map((id) => (
                <option key={id} value={id} disabled={models.has(id)}>
                  {id}
                  {models.has(id) ? ' · 已添加' : ''}
                </option>
              ))}
            </select>
          )}
        </div>
      )}
    </div>
  );
}
