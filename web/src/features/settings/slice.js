import * as api from '../../api.js';
import { CHANNELS, DEFAULT_PARAMS, refLimit, sanitizeParams } from '../../catalog.js';
import {
  assemble,
  defaults,
  importProfiles,
  newId,
  parseProfiles,
  parseSnapshot,
  readKeys,
  writeKeys,
} from './profile.ts';

export const channelOf = (s) => s.channels.find((c) => c.id === s.activeChannel);
export const selectedModel = (s) => s.modelByChannel[s.activeChannel];
export const referenceLimit = (s) => refLimit(channelOf(s).protocol, selectedModel(s));
export const paramKey = (id, model) => JSON.stringify([id, model]);
export const currentParams = (s) => s.params[paramKey(s.activeChannel, selectedModel(s))];
export const resolveParams = (protocol, model, params) => ({
  ...DEFAULT_PARAMS[protocol],
  ...sanitizeParams(protocol, params, model),
});
export function readiness(channel, cfg, managed = false) {
  if (managed) return '';
  if (!cfg?.apiKey?.trim()) return 'API Key';
  if (!cfg.baseUrl?.trim() && !channel.baseUrl) return 'Base URL';
  return '';
}
const keysFrom = (state) => Object.fromEntries(Object.entries(state.channelConfigs).map(([id, c]) => [id, c.apiKey]));
export function settingsSlice(set, get, read, write) {
  const legacy = read('channelConfigs', {}) || {};
  const oldKey = read('sn.apiKey', '') || readLegacyKey();
  if (oldKey && !legacy.sensenova?.apiKey) legacy.sensenova = { ...legacy.sensenova, apiKey: oldKey };
  const preferred = read('activeChannel', 'sensenova');
  const choices = read('modelByChannel', {}) || {};
  const fallback = defaults({}, {});
  const initial = assemble(fallback, {}, preferred, choices);
  const remember = (next) => {
    write('activeChannel', next.activeChannel);
    write('modelByChannel', next.modelByChannel);
    set({ ...next, error: null });
  };
  async function persist(rows, keys, active, models) {
    if (get().revision == null) throw new Error('配置尚未加载，请刷新页面');
    const next = assemble(parseProfiles(rows), keys, active, models);
    const { revision } = await api.putProviders(next.profiles, get().revision);
    set({ revision });
    try {
      writeKeys(next.profiles, keys);
    } catch {
      throw new Error('渠道已保存，但浏览器无法保存密钥，请允许本地存储并刷新页面');
    }
    remember(next);
  }
  return {
    ...initial,
    managed: false,
    revision: null,
    settingsChannelId: null,
    params: read('modelParams', {}) || {},
    async loadProviders() {
      try {
        const snapshot = parseSnapshot(await api.fetchProviders());
        const managed = Boolean(snapshot.managed);
        if (managed && typeof document !== 'undefined') document.documentElement.dataset.brand = 'ftk';
        const state = get();
        const currentActive = state.activeChannel || preferred;
        const currentModels = state.modelByChannel || choices;
        let rows = snapshot.providers;
        const invalid = [];
        if (!rows.length && !managed) rows = defaults(legacy, currentModels, invalid);
        if (managed && !rows.some((row) => !row.disabled)) {
          set({
            managed: true,
            revision: snapshot.revision,
            channels: [],
            channelConfigs: {},
            modelByChannel: {},
            activeChannel: null,
            profiles: [],
            error: '当前没有可用的企业生图渠道，请联系管理员配置。',
          });
          return;
        }
        const keys = managed ? {} : readKeys(rows, legacy);
        const next = assemble(rows, keys, currentActive, snapshot.revision ? currentModels : {}, managed);
        if (!managed && !snapshot.revision && Object.keys(legacy).length) {
          try {
            const result = await api.putProviders(rows, 0);
            snapshot.revision = result.revision;
          } catch (err) {
            if (err.status === 409) return get().loadProviders();
            throw err;
          }
        }
        if (!managed) writeKeys(rows, keys);
        write('modelByChannel', next.modelByChannel);
        const params = { ...get().params };
        const oldParams = read('params', {});
        if (!managed && oldParams && localStorage.getItem('studio.modelParams') === null) {
          for (const protocol of Object.keys(DEFAULT_PARAMS)) {
            const row =
              rows.find((c) => c.id === currentActive && c.protocol === protocol) ||
              rows.find((c) => c.protocol === protocol);
            if (row && oldParams[protocol]) {
              const model =
                protocol === 'sensenova' && !currentModels.sensenova && !legacy.sensenova?.customModel
                  ? 'sensenova-u1.5-lite'
                  : row.model;
              params[paramKey(row.id, model)] = sanitizeParams(protocol, oldParams[protocol], model);
            }
          }
          write('modelParams', params);
        }
        set({ ...next, managed, params, revision: snapshot.revision });
        if (invalid.length) get().setToast(invalid.join('、') + ' 旧配置无效，已恢复预设，请检查接入设置');
      } catch (err) {
        set({ error: '接入配置加载失败，请刷新后重试。' + err.message });
      }
    },
    setSettingsOpen(settingsOpen, id) {
      if (get().managed && settingsOpen) return;
      set({ settingsOpen, settingsChannelId: id || get().activeChannel, paramsOpen: false });
    },
    selectModel(id, model) {
      const channel = get().channels.find((c) => c.id === id && !c.disabled);
      if (!channel || !model) return;
      remember({ activeChannel: id, modelByChannel: { ...get().modelByChannel, [id]: model } });
    },
    async saveProvider(id, config, model, activate) {
      id = id || newId();
      const { apiKey, ...fields } = config;
      fields.baseUrl ||= CHANNELS.find((c) => c.id === id)?.baseUrl || '';
      const row = { ...fields, id, model };
      const state = get();
      const serialized = JSON.stringify(row);
      if ([...Object.values(keysFrom(state)), apiKey].some((key) => key?.length >= 8 && serialized.includes(key)))
        throw new Error('密钥只能填在 API Key 字段中');
      const rows = state.profiles.some((c) => c.id === id)
        ? state.profiles.map((c) => (c.id === id ? row : c))
        : [...state.profiles, row];
      await persist(rows, { ...keysFrom(state), [id]: apiKey }, activate ? id : state.activeChannel, {
        ...state.modelByChannel,
        [id]: model,
      });
      return id;
    },
    async removeProvider(id) {
      if (!id.startsWith('custom-')) throw new Error('无法删除内置渠道');
      const s = get();
      await persist(
        s.profiles.filter((c) => c.id !== id),
        keysFrom(s),
        s.activeChannel,
        s.modelByChannel,
      );
    },
    exportProviders: () => ({ version: 1, providers: get().profiles }),
    async importProviders(value) {
      const s = get();
      await persist([...s.profiles, ...importProfiles(value)], keysFrom(s), s.activeChannel, s.modelByChannel);
    },
    setParam(protocol, key, value) {
      const s = get();
      if (channelOf(s).protocol !== protocol) return;
      const id = paramKey(s.activeChannel, selectedModel(s));
      const params = { ...s.params, [id]: { ...s.params[id], [key]: value } };
      write('modelParams', params);
      set({ params });
    },
    resetParams() {
      const params = { ...get().params };
      delete params[paramKey(get().activeChannel, selectedModel(get()))];
      write('modelParams', params);
      set({ params });
    },
    restoreNode(node, withParams) {
      const channel = get().channels.find(
        (c) => !c.disabled && c.protocol === node.protocol && (!node.provider || c.id === node.provider),
      );
      if (!channel) return false;
      const model = node.model || get().modelByChannel[channel.id];
      get().selectModel(channel.id, model);
      if (withParams) {
        const params = {
          ...get().params,
          [paramKey(channel.id, model)]: sanitizeParams(channel.protocol, node.params, model),
        };
        write('modelParams', params);
        set({ params });
      }
      return true;
    },
  };
}
function readLegacyKey() {
  try {
    return JSON.parse(localStorage.getItem('sn.apiKey') || 'null');
  } catch {
    return null;
  }
}
