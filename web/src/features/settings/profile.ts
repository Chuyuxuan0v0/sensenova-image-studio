import type { z } from 'zod';
import { backup, profile, profiles, configSnapshot } from '../../../../shared/providers.mjs';
import { CHANNELS, modelsForProtocol } from '../../catalog.js';

export type Profile = z.infer<typeof profile>;
type ChannelConfig = Omit<Profile, 'model' | 'id'> & { apiKey: string };
type LocalKey = { apiKey: string; baseUrl: string; protocol: string };
type Legacy = { apiKey?: string; baseUrl?: string; customModel?: string };
const keySlot = 'studio.providerKeys.v1';

export function parseSnapshot(value: unknown) {
  const parsed = configSnapshot.safeParse(value);
  if (!parsed.success) throw new Error('无法读取供应商配置，请检查本地服务版本');
  return parsed.data;
}

export function parseProfiles(value: unknown): Profile[] {
  const parsed = profiles.safeParse(value);
  if (!parsed.success) throw new Error('请检查供应商名称、地址和模型 ID，渠道总数最多 100 个');
  if (parsed.data.every((p) => p.disabled)) throw new Error('请至少保留一个启用的渠道');
  return parsed.data;
}

export function importProfiles(value: unknown): Profile[] {
  const parsed = backup.safeParse(value);
  if (!parsed.success || !parsed.data.providers.length) throw new Error('文件格式不正确，请选择已导出的渠道配置');
  return parsed.data.providers.map((row) => ({ ...row, id: newId(), name: row.name.slice(0, 75) + ' (导入)' }));
}
export const newId = () => 'custom-' + crypto.randomUUID();

export function defaults(
  legacy: Record<string, Legacy>,
  models: Record<string, string>,
  invalid: string[] = [],
): Profile[] {
  return CHANNELS.map((c) => {
    const cfg = legacy[c.id];
    const custom = typeof cfg?.customModel === 'string' ? cfg.customModel.trim() : '';
    const parsed = profile.safeParse({
      id: c.id,
      name: c.name,
      protocol: c.protocol,
      baseUrl: typeof cfg?.baseUrl === 'string' ? cfg.baseUrl.trim() || c.baseUrl : c.baseUrl,
      disabled: false,
      customModels: custom ? [custom] : [],
      model: custom || models[c.id] || c.models[0].id,
    });
    if (
      !parsed.success ||
      (cfg?.apiKey && cfg.apiKey.length >= 8 && JSON.stringify(parsed.data).includes(cfg.apiKey))
    ) {
      invalid.push(c.name);
      return profile.parse({
        id: c.id,
        name: c.name,
        protocol: c.protocol,
        baseUrl: c.baseUrl,
        disabled: false,
        customModels: [],
        model: c.models[0].id,
      });
    }
    return parsed.data;
  });
}

export function readKeys(rows: Profile[], legacy: Record<string, Legacy>) {
  const stored: Record<string, LocalKey> = JSON.parse(localStorage.getItem(keySlot) || '{}');
  const keys: Record<string, string> = {};
  for (const row of rows) {
    const secret = stored[row.id];
    // Never attach an existing key to a changed server address.
    if (secret) {
      if (secret.baseUrl === row.baseUrl && secret.protocol === row.protocol) keys[row.id] = secret.apiKey;
    } else {
      const previous = legacy[row.id];
      const builtIn = CHANNELS.find((c) => c.id === row.id);
      if (
        typeof previous?.apiKey === 'string' &&
        builtIn?.protocol === row.protocol &&
        (typeof previous.baseUrl !== 'string' || !previous.baseUrl.trim()
          ? builtIn.baseUrl
          : previous.baseUrl.trim()) === row.baseUrl
      )
        keys[row.id] = previous.apiKey;
    }
  }
  return keys;
}
export function writeKeys(rows: Profile[], keys: Record<string, string>) {
  const secrets: Record<string, LocalKey> = {};
  for (const { id, baseUrl, protocol } of rows) secrets[id] = { baseUrl, protocol, apiKey: keys[id] || '' };
  localStorage.setItem(keySlot, JSON.stringify(secrets));
}

export function assemble(
  rows: Profile[],
  keys: Record<string, string>,
  preferred: string,
  choices: Record<string, string>,
  managed = false,
) {
  const channelConfigs: Record<string, ChannelConfig> = {};
  const modelByChannel: Record<string, string> = {};
  const channels = rows.map(({ model, id, ...cfg }) => {
    const builtIn = CHANNELS.find((c) => c.id === id);
    if (builtIn && builtIn.protocol !== cfg.protocol) throw new Error('预设渠道的协议不可更改');
    const preset = managed ? [] : (builtIn?.models ?? modelsForProtocol(cfg.protocol));
    const models = [
      ...preset,
      ...cfg.customModels.filter((name) => !preset.some((m) => m.id === name)).map((id) => ({ id, name: id })),
    ];
    channelConfigs[id] = { ...cfg, apiKey: keys[id] || '' };
    modelByChannel[id] = models.some((m) => m.id === choices[id]) ? choices[id] : model;
    return {
      ...builtIn,
      id,
      custom: !builtIn,
      name: cfg.name,
      protocol: cfg.protocol,
      models,
      baseUrl: builtIn?.baseUrl || '',
      disabled: cfg.disabled,
      badge: builtIn?.badge || (managed ? '企业' : 'API'),
      note: builtIn?.note || (managed ? '企业统一托管渠道' : '自定义渠道'),
    };
  });
  const activeChannel =
    channels.find((c) => c.id === preferred && !c.disabled)?.id ?? channels.find((c) => !c.disabled)?.id;
  if (!activeChannel) throw new Error('没有可用渠道');
  return { channels, channelConfigs, modelByChannel, activeChannel, profiles: rows };
}
