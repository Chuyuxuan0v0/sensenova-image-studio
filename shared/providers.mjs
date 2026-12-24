import { z } from 'zod';

export const protocols = z.enum([
  'sensenova',
  'openai-images',
  'openai-chat',
  'gemini-interactions',
  'gemini-generatecontent',
]);
export const modelName = z
  .string()
  .trim()
  .min(1)
  .max(200)
  .regex(/^[^\s\p{Cc}]+$/u);
export const endpoint = z
  .string()
  .trim()
  .max(2048)
  .refine((value) => {
    try {
      const url = new URL(value);
      return /^https?:$/.test(url.protocol) && !url.username && !url.password && !url.search && !url.hash;
    } catch {
      return false;
    }
  }, '请填写不含认证信息、查询参数或片段的 HTTP(S) 地址');
export const profile = z.strictObject({
  id: z
    .string()
    .regex(/^(sensenova|google|openai|relay-(openai|gemini|chat)|custom-[a-f0-9-]{36}|managed-[a-z0-9-]+)$/),
  name: z.string().trim().min(1).max(80),
  protocol: protocols,
  baseUrl: z.union([z.literal(''), endpoint]),
  disabled: z.boolean(),
  customModels: z.array(modelName).max(500),
  model: modelName,
});
export const builtInProtocols = {
  sensenova: 'sensenova',
  google: 'gemini-interactions',
  openai: 'openai-images',
  'relay-openai': 'openai-images',
  'relay-gemini': 'gemini-generatecontent',
  'relay-chat': 'openai-chat',
};
export const profiles = z
  .array(profile)
  .max(100)
  .refine((rows) => new Set(rows.map((row) => row.id)).size === rows.length, '渠道 ID 重复');
export const backup = z.strictObject({ version: z.literal(1), providers: profiles });
const snapshotFields = {
  revision: z.number().int().nonnegative(),
  providers: profiles,
};
export const configSnapshot = z.strictObject({ ...snapshotFields, managed: z.boolean().optional() });
export const savedSnapshot = z
  .strictObject({ ...snapshotFields, managed: z.boolean().optional() })
  .refine(
    ({ providers, managed }) =>
      managed !== true &&
      !providers.some((p) => p.id.startsWith('managed-')) &&
      providers.some((p) => !p.disabled) &&
      Object.entries(builtInProtocols).every(([id, protocol]) =>
        providers.some((p) => p.id === id && p.protocol === protocol),
      ),
    '不能保存托管渠道配置',
  );
export const discovery = z.strictObject({
  protocol: protocols.exclude(['sensenova']),
  baseUrl: endpoint,
  apiKey: z.string().trim().min(1).max(8192),
});
