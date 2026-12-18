import { useRef, useState } from 'react';
import { AlertDialog, Dialog } from 'radix-ui';
import { DownloadSimple, PlugsConnected, UploadSimple, X } from '@phosphor-icons/react';
import { useStore } from '../store.js';
import { modelsForProtocol } from '../catalog.js';
import ProviderList from '../features/settings/ProviderList.jsx';
import ProviderEditor from '../features/settings/ProviderEditor.jsx';

function readDraft(id) {
  const { channels, channelConfigs, activeChannel, modelByChannel } = useStore.getState();
  const channel = channels.find((c) => c.id === id) || channels.find((c) => c.id === activeChannel) || channels[0];
  const config = channelConfigs[channel.id] || {};
  return {
    id: channel.id,
    name: channel.name,
    protocol: channel.protocol,
    apiKey: config.apiKey || '',
    baseUrl: config.baseUrl || channel.baseUrl || '',
    disabled: Boolean(config.disabled),
    modelText: (config.customModels || []).join('\n'),
    modelId: modelByChannel[channel.id] || channel.models[0]?.id,
  };
}

function newDraft() {
  const protocol = 'openai-images';
  return {
    id: null,
    name: '',
    protocol,
    apiKey: '',
    baseUrl: '',
    disabled: false,
    modelText: '',
    modelId: modelsForProtocol(protocol)[0]?.id,
  };
}

function ConfirmAction({ action, onCancel }) {
  return (
    <AlertDialog.Root open onOpenChange={(open) => !open && onCancel()}>
      <AlertDialog.Portal>
        <AlertDialog.Overlay className="fixed inset-0 z-50 bg-scrim" />
        <AlertDialog.Content className="core-solid fixed top-1/2 left-1/2 z-50 w-[min(92vw,380px)] -translate-1/2 p-5">
          <AlertDialog.Title className="font-semibold">{action.title}</AlertDialog.Title>
          <AlertDialog.Description className="mt-2 text-sm break-words text-ink-2">
            {action.message}
          </AlertDialog.Description>
          <footer className="mt-5 flex justify-end gap-2 text-sm">
            <AlertDialog.Cancel className="pill px-4 py-2">取消</AlertDialog.Cancel>
            <AlertDialog.Action onClick={action.run} className="rounded-full bg-err px-4 py-2 font-medium text-white">
              {action.label}
            </AlertDialog.Action>
          </footer>
        </AlertDialog.Content>
      </AlertDialog.Portal>
    </AlertDialog.Root>
  );
}

function ProviderSettings() {
  const channels = useStore((s) => s.channels);
  const [original, setOriginal] = useState(() => readDraft(useStore.getState().settingsChannelId));
  const [draft, setDraft] = useState(original);
  const [action, setAction] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const fileInput = useRef(null);
  const channel = channels.find((c) => c.id === draft.id);
  const dirty = Object.keys(original).some((key) => original[key] !== draft[key]);
  const close = () => useStore.getState().setSettingsOpen(false);

  function reset(next) {
    setOriginal(next);
    setDraft(next);
    setError('');
  }

  function leave(run) {
    if (busy) return;
    if (!dirty) return run();
    setAction({ title: '放弃未保存的更改？', message: '当前渠道的修改尚未保存。', label: '放弃更改', run });
  }

  function duplicate() {
    const copy = { ...original, id: null, name: original.name.slice(0, 77) + ' 副本', apiKey: '', disabled: false };
    const defaults = new Set(modelsForProtocol(copy.protocol).map((m) => m.id));
    copy.modelText = channel.models
      .filter((m) => !defaults.has(m.id))
      .map((m) => m.id)
      .join('\n');
    reset(copy);
  }

  function remove() {
    setAction({
      title: '删除渠道？',
      message: `「${channel.name}」的接入配置和本地密钥将被删除。已生成的图片不受影响。`,
      label: '删除渠道',
      run: async () => {
        setBusy(true);
        try {
          await useStore.getState().removeProvider(channel.id);
          reset(readDraft());
          useStore.getState().setToast('已删除渠道');
        } catch (err) {
          setError(err.message);
        } finally {
          setBusy(false);
        }
      },
    });
  }

  async function save(customModels, modelId, activate) {
    const { id, name, apiKey, baseUrl, protocol, disabled } = draft;
    setBusy(true);
    try {
      const config = {
        name: name.trim(),
        apiKey: apiKey.trim(),
        baseUrl: baseUrl.trim(),
        protocol,
        disabled,
        customModels,
      };
      const savedId = await useStore.getState().saveProvider(id, config, modelId, activate);
      reset(readDraft(savedId));
      if (activate) close();
      useStore.getState().setToast(activate ? '已保存并使用该渠道' : '渠道已保存');
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  function exportSettings() {
    try {
      const content = JSON.stringify(useStore.getState().exportProviders(), null, 2);
      const link = document.createElement('a');
      link.href = URL.createObjectURL(new Blob([content], { type: 'application/json' }));
      link.download = 'image-studio-providers.json';
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 1000);
      useStore.getState().setToast('已导出保存的渠道配置，不含 API Key');
    } catch (err) {
      setError(err.message);
    }
  }

  async function importSettings(event) {
    const file = event.target.files[0];
    event.target.value = '';
    if (!file) return;
    setBusy(true);
    try {
      if (file.size > 8 * 1024 * 1024) throw new Error('配置文件不能超过 8 MB');
      const data = JSON.parse(await file.text());
      if (!fileInput.current) return;
      await useStore.getState().importProviders(data);
      setError('');
      useStore.getState().setToast('已导入为新渠道，请单独填写 API Key');
    } catch (err) {
      setError(err instanceof SyntaxError ? '无法解析配置文件，请选择有效的 JSON 文件' : err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog.Root open onOpenChange={(open) => !open && leave(close)}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-scrim backdrop-blur-sm" />
        <Dialog.Content
          onOpenAutoFocus={(event) => event.preventDefault()}
          className="shell fixed inset-2 z-40 m-auto max-h-[752px] max-w-[866px] sm:inset-5"
        >
          <fieldset
            disabled={busy}
            aria-busy={busy}
            className="core-solid flex h-full min-w-0 flex-col overflow-hidden text-sm disabled:cursor-wait"
          >
            <header className="flex shrink-0 items-center gap-2 border-b border-hairline px-3 py-3 sm:px-5">
              <PlugsConnected size={20} className="hidden text-accent sm:block" />
              <Dialog.Title className="mr-auto text-base font-semibold">接入设置</Dialog.Title>
              <input ref={fileInput} type="file" hidden accept=".json,application/json" onChange={importSettings} />
              <button
                type="button"
                className="pill h-8 px-2.5"
                aria-label="导入配置"
                title="导入为新渠道"
                onClick={() => fileInput.current.click()}
              >
                <UploadSimple size={16} />
                <span className="hidden sm:inline">导入</span>
              </button>
              <button
                type="button"
                className="pill h-8 px-2.5"
                aria-label="导出配置"
                title="导出已保存的渠道，不含 API Key"
                onClick={exportSettings}
              >
                <DownloadSimple size={16} />
                <span className="hidden sm:inline">导出</span>
              </button>
              <Dialog.Close
                aria-label="关闭设置"
                className="grid size-8 place-items-center rounded-full text-ink-2 hover:bg-shell hover:text-ink"
              >
                <X size={17} />
              </Dialog.Close>
            </header>
            <div className="flex min-h-0 flex-1 flex-col md:flex-row">
              <ProviderList
                selected={draft.id}
                onSelect={(id) => id !== draft.id && leave(() => reset(readDraft(id)))}
                onAdd={() => leave(() => reset(newDraft()))}
              />
              <ProviderEditor
                key={draft.id || 'new'}
                draft={draft}
                channel={channel}
                dirty={dirty}
                error={error}
                onError={setError}
                onChange={(patch) => {
                  const destinationChanged =
                    ('baseUrl' in patch && patch.baseUrl.trim() !== original.baseUrl) ||
                    ('protocol' in patch && patch.protocol !== original.protocol);
                  const clearKey =
                    destinationChanged && original.baseUrl && original.apiKey && draft.apiKey === original.apiKey;
                  setDraft({ ...draft, ...patch, ...(clearKey ? { apiKey: '' } : {}) });
                  setError('');
                }}
                onSave={save}
                onDuplicate={() => leave(duplicate)}
                onDelete={remove}
              />
            </div>
          </fieldset>
          {action && <ConfirmAction action={action} onCancel={() => setAction(null)} />}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

export default function SettingsSheet() {
  const open = useStore((s) => s.settingsOpen);
  return open ? <ProviderSettings /> : null;
}
