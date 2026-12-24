/**
 * catalog.js — 渠道（channel）与模型目录、参数表单定义
 *
 * 「渠道」= 一组接入配置（协议 + Base URL + API Key），模型挂在渠道下。
 * 官方渠道的 Base URL 预填好；中转渠道由用户自己填。
 * 协议（protocol）决定请求怎么发，真正的翻译在服务端 lib/providers.js。
 */

/** 单次生成可带的参考图上限：与上游（Nano Banana）一致，超出会被直接拒绝 */
export const MAX_REF_IMAGES = 14;
export const U16 = 'sensenova-u1.6-lite';
export const refLimit = (protocol, id) => (protocol === 'sensenova' && id === U16 ? 5 : MAX_REF_IMAGES);

/**
 * UI 侧「一次生成出几张」的产品上限（成本考虑）。
 * 与协议层的上游安全上限（lib/providers.js 的 MAX_IMAGES_PER_CALL = 10）语义不同：
 * 那个管「不越过上游硬限制」，这个管「一次点击最多出几张」。
 */
export const MAX_GENERATION_COUNT = 4;

export const PROTOCOL_INFO = {
  sensenova: {
    name: 'SenseNova JSON',
    desc: '商汤官方图片接口：/images/generations 与 /images/edits',
  },
  'gemini-interactions': {
    name: 'Gemini Interactions',
    desc: 'Google 官方当前主推的接口（v1beta/interactions）',
  },
  'gemini-generatecontent': {
    name: 'Gemini generateContent',
    desc: '官方仍支持的旧接口；多数 Gemini 中转用这个',
  },
  'openai-images': {
    name: 'OpenAI Images',
    desc: 'OpenAI 官方 /images/generations 与 /images/edits',
  },
  'openai-chat': {
    name: 'OpenAI 兼容 Chat',
    desc: '中转站把生图模型挂在 /chat/completions 上时用',
  },
};

const GPT_IMAGE_MODELS = [
  { id: 'gpt-image-2.5-sunburst', name: 'GPT Image 2.5 Sunburst', desc: '推荐，支持 xhigh / max 画质' },
  { id: 'gpt-image-2.5-flare', name: 'GPT Image 2.5 Flare', desc: '2.5 另一个版本，支持 xhigh / max' },
  { id: 'gpt-image-2', name: 'GPT Image 2', desc: '支持任意 16 倍数分辨率' },
  { id: 'gpt-image-1.5', name: 'GPT Image 1.5', desc: '上一代，支持 input_fidelity' },
  { id: 'gpt-image-1-mini', name: 'GPT Image 1 mini', desc: '最快最便宜' },
  { id: 'chatgpt-image-latest', name: 'ChatGPT Image Latest', desc: '跟随 ChatGPT 的最新版' },
];

const NANO_BANANA_MODELS = [
  {
    id: 'gemini-nano-banana-2.1',
    name: 'Nano Banana 2.1',
    desc: '主力：1K/2K/4K，最多 14 张参考图',
    extendedRatios: true,
  },
  { id: 'gemini-3.1-flash-image', name: 'Nano Banana 2', desc: '上一代高效主力，额外支持 0.5K', extendedRatios: true },
  {
    id: 'gemini-3.1-flash-lite-image',
    name: 'Nano Banana 2 Lite',
    desc: '最快最便宜，不适合多参考图',
    extendedRatios: true,
  },
  { id: 'gemini-3-pro-image', name: 'Nano Banana Pro', desc: '复杂指令、品牌一致性与文字渲染', extendedRatios: false },
  {
    id: 'gemini-2.5-flash-image',
    name: 'Nano Banana（2.5）',
    desc: '最初的版本，建议迁移到 2.1',
    extendedRatios: false,
  },
];

export const CHANNELS = [
  {
    id: 'sensenova',
    name: 'SenseNova',
    badge: 'SN',
    protocol: 'sensenova',
    baseUrl: 'https://token.sensenova.cn/v1',
    keyPlaceholder: 'sk-...',
    keyUrl: 'https://platform.sensenova.cn/console/keys',
    note: '商汤官方',
    models: [
      { id: U16, name: 'U1.6 Lite', desc: '文生图 / 最多 5 张参考图 · 自修正' },
      { id: 'sensenova-u1.5-lite', name: 'U1.5 Lite', desc: '文生图 / 图片编辑' },
    ],
  },
  {
    id: 'google',
    name: 'Nano Banana',
    badge: 'NB',
    protocol: 'gemini-interactions',
    baseUrl: 'https://generativelanguage.googleapis.com',
    keyPlaceholder: 'AIza...',
    keyUrl: 'https://aistudio.google.com/apikey',
    note: 'Google 官方原生',
    models: NANO_BANANA_MODELS,
  },
  {
    id: 'openai',
    name: 'GPT Image',
    badge: 'GI',
    protocol: 'openai-images',
    baseUrl: 'https://api.openai.com/v1',
    keyPlaceholder: 'sk-...',
    keyUrl: 'https://platform.openai.com/api-keys',
    note: 'OpenAI 官方',
    models: GPT_IMAGE_MODELS,
  },
  {
    id: 'relay-openai',
    name: '中转 · Images 协议',
    badge: 'R1',
    protocol: 'openai-images',
    baseUrl: '',
    basePlaceholder: 'https://你的中转地址/v1',
    keyPlaceholder: 'sk-...',
    note: 'OpenAI 兼容中转（New API / One API 等）',
    relay: true,
    models: [...GPT_IMAGE_MODELS, ...NANO_BANANA_MODELS],
  },
  {
    id: 'relay-gemini',
    name: '中转 · Gemini 原生',
    badge: 'R2',
    protocol: 'gemini-generatecontent',
    baseUrl: '',
    basePlaceholder: 'https://你的中转地址',
    keyPlaceholder: 'sk-...',
    note: '中转直接透传 Gemini generateContent',
    relay: true,
    models: NANO_BANANA_MODELS,
  },
  {
    id: 'relay-chat',
    name: '中转 · Chat 生图',
    badge: 'R3',
    protocol: 'openai-chat',
    baseUrl: '',
    basePlaceholder: 'https://你的中转地址/v1',
    keyPlaceholder: 'sk-...',
    note: '中转把生图模型挂在 /chat/completions',
    relay: true,
    models: NANO_BANANA_MODELS,
  },
];

export function modelsForProtocol(protocol) {
  return CHANNELS.find((c) => c.protocol === protocol)?.models || [];
}
export const modelById = (channel, modelId) => channel?.models?.find((m) => m.id === modelId) || null;

/* ------------------------------------------------------------------ 参数表单 */

export const RATIOS = [
  { v: '', label: '自动', w: 0, h: 0 },
  { v: '1:1', label: '1:1', w: 1, h: 1 },
  { v: '16:9', label: '16:9', w: 16, h: 9 },
  { v: '9:16', label: '9:16', w: 9, h: 16 },
  { v: '4:3', label: '4:3', w: 4, h: 3 },
  { v: '3:4', label: '3:4', w: 3, h: 4 },
  { v: '3:2', label: '3:2', w: 3, h: 2 },
  { v: '2:3', label: '2:3', w: 2, h: 3 },
  { v: '4:5', label: '4:5', w: 4, h: 5 },
  { v: '5:4', label: '5:4', w: 5, h: 4 },
  { v: '21:9', label: '21:9', w: 21, h: 9 },
  { v: '4:1', label: '4:1', w: 4, h: 1, extended: true },
  { v: '1:4', label: '1:4', w: 1, h: 4, extended: true },
  { v: '8:1', label: '8:1', w: 8, h: 1, extended: true },
  { v: '1:8', label: '1:8', w: 1, h: 8, extended: true },
];

const FORMATS = [
  ['png', 'PNG'],
  ['jpeg', 'JPEG'],
  ['webp', 'WEBP'],
];

export const PARAM_SCHEMA = {
  sensenova: [
    {
      key: 'size',
      label: '尺寸',
      type: 'select',
      options: [
        ['auto', '自动'],
        ['2048x2048', '2048 × 2048 · 1:1'],
        ['2720x1536', '2720 × 1536 · 16:9'],
        ['1536x2720', '1536 × 2720 · 9:16'],
        ['1664x2496', '1664 × 2496 · 2:3'],
        ['2496x1664', '2496 × 1664 · 3:2'],
        ['4096x4096', '4096 × 4096 · 1:1'],
      ],
    },
    { key: 'output_format', label: '输出格式', type: 'segment', options: FORMATS },
    {
      key: 'response_format',
      label: '返回方式',
      type: 'segment',
      options: [
        ['b64_json', 'base64'],
        ['url', 'URL'],
      ],
    },
    { key: 'watermark', label: '官方水印', type: 'toggle', desc: '关掉可得到无水印图' },
    { key: 'prompt_extend', label: 'Prompt 润色', type: 'toggle', desc: '让模型自动补全描述' },
    { key: 'n', label: '数量', type: 'count', max: MAX_GENERATION_COUNT },
  ],
  'gemini-interactions': [
    { key: 'aspect_ratio', label: '比例', type: 'ratio' },
    {
      key: 'image_size',
      label: '分辨率',
      type: 'segment',
      options: [
        ['auto', '自动'],
        ['1K', '1K'],
        ['2K', '2K'],
        ['4K', '4K'],
      ],
    },
    { key: 'output_format', label: '输出格式', type: 'segment', options: FORMATS },
    { key: 'grounding', label: 'Google 搜索接地', type: 'toggle', desc: '允许模型查实时信息再画' },
    { key: 'n', label: '数量', type: 'count', max: MAX_GENERATION_COUNT },
  ],
  'gemini-generatecontent': [
    { key: 'aspect_ratio', label: '比例', type: 'ratio' },
    {
      key: 'image_size',
      label: '分辨率',
      type: 'segment',
      options: [
        ['auto', '自动'],
        ['1K', '1K'],
        ['2K', '2K'],
        ['4K', '4K'],
      ],
    },
    { key: 'n', label: '数量', type: 'count', max: MAX_GENERATION_COUNT },
  ],
  'openai-images': [
    {
      key: 'size',
      label: '尺寸',
      type: 'select',
      hint: 'gpt-image-2 / 2.5 可填任意 16 倍数分辨率，如 1536x864',
      options: [
        ['auto', '自动'],
        ['1024x1024', '1024 × 1024 · 1:1'],
        ['1536x1024', '1536 × 1024 · 3:2'],
        ['1024x1536', '1024 × 1536 · 2:3'],
      ],
      custom: true,
    },
    {
      key: 'quality',
      label: '画质',
      type: 'segment',
      hint: 'xhigh / max 仅 2.5 Sunburst 与 Flare 支持',
      options: [
        ['auto', '自动'],
        ['low', '低'],
        ['medium', '中'],
        ['high', '高'],
        ['xhigh', '极高'],
        ['max', '最高'],
      ],
    },
    {
      key: 'background',
      label: '背景',
      type: 'segment',
      options: [
        ['auto', '自动'],
        ['opaque', '不透明'],
        ['transparent', '透明'],
      ],
    },
    { key: 'output_format', label: '输出格式', type: 'segment', options: FORMATS },
    {
      key: 'moderation',
      label: '内容审核',
      type: 'segment',
      options: [
        ['auto', '标准'],
        ['low', '宽松'],
      ],
    },
    { key: 'n', label: '数量', type: 'count', max: MAX_GENERATION_COUNT },
  ],
  'openai-chat': [{ key: 'n', label: '数量', type: 'count', max: MAX_GENERATION_COUNT }],
};

export const DEFAULT_PARAMS = {
  sensenova: {
    size: 'auto',
    output_format: 'png',
    response_format: 'b64_json',
    watermark: false,
    prompt_extend: true,
    n: 1,
  },
  'gemini-interactions': { aspect_ratio: '', image_size: 'auto', output_format: 'png', grounding: false, n: 1 },
  'gemini-generatecontent': { aspect_ratio: '', image_size: 'auto', n: 1 },
  'openai-images': {
    size: 'auto',
    quality: 'auto',
    background: 'auto',
    output_format: 'png',
    moderation: 'auto',
    n: 1,
  },
  'openai-chat': { n: 1 },
};

/** 只保留该协议真正支持的参数，避免把别家的字段发给上游 */
export function sanitizeParams(protocol, params, modelId) {
  const schema = fieldsFor(protocol, modelId);
  const allowed = new Set(schema.map((f) => f.key));
  const out = {};
  for (const [k, v] of Object.entries(params || {})) {
    if (allowed.has(k) && v !== undefined && v !== null && v !== '') out[k] = v;
  }
  if (protocol === 'sensenova' && modelId === U16) {
    out.n = 1;
    out.self_correction = params?.self_correction !== false;
  }
  if (protocol === 'openai-images' && !allowsMax(modelId) && ['max', 'xhigh'].includes(out.quality))
    out.quality = 'auto';
  if (
    protocol.startsWith('gemini') &&
    !NANO_BANANA_MODELS.find((m) => m.id === modelId)?.extendedRatios &&
    RATIOS.some((r) => r.extended && r.v === out.aspect_ratio)
  )
    delete out.aspect_ratio;
  return out;
}

/** 侧栏与检查器里展示用的参数摘要 */
export function describeParams(protocol, params) {
  const schema = fieldsFor(protocol, params?.self_correction !== undefined ? U16 : undefined);
  const rows = [];
  for (const field of schema) {
    const raw = params?.[field.key];
    if (raw === undefined || raw === null || raw === '') continue;
    let value = raw;
    if (field.type === 'toggle') value = raw ? '开' : '关';
    if (field.type === 'ratio') value = raw || '自动';
    if (field.type === 'segment' || field.type === 'select') {
      const opt = field.options.find(([v]) => v === raw);
      value = opt ? opt[1] : raw;
    }
    rows.push([field.label, String(value)]);
  }
  return rows;
}

/** 节点上显示的一行短标签，例如「16:9 · 2K」 */
export function shortParamTag(protocol, params) {
  const p = params || {};
  if (protocol === 'sensenova') return p.size && p.size !== 'auto' ? p.size.replace('x', '×') : 'auto';
  if (protocol?.startsWith('gemini')) {
    const parts = [p.aspect_ratio || 'auto'];
    if (p.image_size && p.image_size !== 'auto') parts.push(p.image_size);
    return parts.join(' · ');
  }
  if (protocol === 'openai-images') {
    const parts = [p.size && p.size !== 'auto' ? p.size.replace('x', '×') : 'auto'];
    if (p.quality && p.quality !== 'auto') parts.push(p.quality);
    return parts.join(' · ');
  }
  return '';
}

/** 模型 ID 的短显示名，节点卡片 / 检查器 / 选择器共用 */
const MODEL_LABEL = {
  [U16]: 'U1.6 Lite',
  'sensenova-u1.5-lite': 'U1.5 Lite',
  'gemini-nano-banana-2.1': 'NB 2.1',
  'gemini-3.1-flash-image': 'NB 2',
  'gemini-3.1-flash-lite-image': 'NB 2 Lite',
  'gemini-3-pro-image': 'NB Pro',
  'gemini-2.5-flash-image': 'NB 2.5',
  'gpt-image-2.5-sunburst': 'GPT 2.5 Sunburst',
  'gpt-image-2.5-flare': 'GPT 2.5 Flare',
  'gpt-image-2': 'GPT 2',
  'gpt-image-1.5': 'GPT 1.5',
  'gpt-image-1-mini': 'GPT 1 mini',
  'chatgpt-image-latest': 'ChatGPT Image',
};

export const modelLabel = (id) => (id ? MODEL_LABEL[id] || id : null);

const allowsMax = (id) => !GPT_IMAGE_MODELS.some((m) => m.id === id) || id.startsWith('gpt-image-2.5-');
export function fieldsFor(protocol, modelId) {
  const fields = PARAM_SCHEMA[protocol] || [];
  if (protocol === 'sensenova' && modelId === U16) {
    return fields.map((field) => {
      if (field.key === 'size') return { ...field, custom: true, hint: '宽高 512 至 4096，32 的倍数' };
      if (field.key === 'n')
        return { key: 'self_correction', label: '自修正', type: 'toggle', desc: '提升图片文字准确性及整体画质' };
      return field;
    });
  }
  if (protocol === 'openai-images' && !allowsMax(modelId))
    return fields.map((field) =>
      field.key === 'quality' ? { ...field, hint: '', options: field.options.slice(0, 4) } : field,
    );
  return fields;
}

export function validSize(value, protocol, modelId) {
  if (value === 'auto') return true;
  if (!/^\d+x\d+$/.test(value)) return false;
  const [w, h] = value.split('x').map(Number);
  if (protocol === 'sensenova' && modelId === U16)
    return [w, h].every((n) => n >= 512 && n <= 4096 && n % 32 === 0) && Math.max(w, h) <= 3 * Math.min(w, h);
  return [w, h].every((n) => n > 0 && n % 16 === 0);
}
