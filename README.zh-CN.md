# 图像创作台 · 多模型生图与时间树归档

[![License: MIT](https://img.shields.io/badge/License-MIT-4c82fb.svg)](LICENSE)

[English](README.md) · **中文**

一个跑在本机的图像创作台：接入 **SenseNova**、**Nano Banana（Gemini）**、**GPT Image** 以及任意 **OpenAI 兼容中转**，文生图 / 图片编辑，结果自动本地归档，并用**可分支的时间树**回溯每一次生成。

![演示：一次文生图分支出两条编辑](docs/demo.png)

> 中英双语平台介绍：[docs/platform-intro.md](docs/platform-intro.md)

## 界面：画布优先

整个视口就是画布，其余都是浮在它上面的：

| 区域 | 内容 |
|------|------|
| 顶部左浮岛 | 品牌 + **项目切换器**（新建 / 改名 / 删除） |
| 顶部右浮岛 | 节点数、**明暗主题切换**、接入设置、`output/` 归档入口 |
| 画布 | React Flow 时间树：节点可拖动、缩放、平移、小地图；把图片拖进画布即加入参考图 |
| 底部命令栏 | Prompt、模型选择、参数摘要、数量、生成（`Ctrl` / `⌘` + `Enter`） |
| 右侧抽屉 | 生成参数（按协议变化）、接入设置、节点检查器 |

![深色主题](docs/ui-overview.jpg)

![浅色主题](docs/ui-light.jpg)

- **明暗双主题**：右上角一键切换。深色是暗房，浅色是暖纸白。
- **时间树**：每张结果是一个节点。文生图是根节点，图片编辑挂在参考图所属节点之下，所以能像 git 一样从任意历史节点开出分支。
- **分支**：点一个节点 → 检查器里「基于此编辑」，参考图与 prompt 自动回填，新结果挂在该节点之下。
- **项目**：每个项目有独立的时间树与归档目录（`output/projects/<id>/`）。删除会把目录移到 `output/.trash/`，可手动恢复。

![节点检查器](docs/ui-inspector.jpg)

## 渠道与协议

「渠道」= 协议 + Base URL + API Key，模型挂在渠道下。官方渠道的 Base URL 已预填，中转渠道自己填。

| 渠道 | 协议 | 默认 Base URL | 说明 |
|------|------|---------------|------|
| SenseNova | SenseNova JSON | `https://token.sensenova.cn/v1` | 商汤官方 |
| Nano Banana | Gemini Interactions | `https://generativelanguage.googleapis.com` | Google 官方原生 |
| GPT Image | OpenAI Images | `https://api.openai.com/v1` | OpenAI 官方 |
| 中转 · Images 协议 | OpenAI Images | 自填 | New API / One API 等 OpenAI 兼容中转 |
| 中转 · Gemini 原生 | Gemini generateContent | 自填 | 中转直接透传 Gemini 原生接口 |
| 中转 · Chat 生图 | OpenAI 兼容 Chat | 自填 | 生图模型挂在 `/chat/completions` |

模型可以在界面里选，也可以用「自定义模型 ID」填任意 ID：

- **SenseNova**：`sensenova-u1.5-lite`
- **Nano Banana**：`gemini-nano-banana-2.1`、`gemini-3.1-flash-image`、`gemini-3.1-flash-lite-image`、`gemini-3-pro-image`、`gemini-2.5-flash-image`
- **GPT Image**：`gpt-image-2.5-sunburst`、`gpt-image-2.5-flare`、`gpt-image-2`、`gpt-image-1.5`、`gpt-image-1-mini`、`chatgpt-image-latest`

参数抽屉按协议换表单：

- **SenseNova**：尺寸、输出格式、返回方式、官方水印、Prompt 润色、数量
- **Gemini**：比例（1:1 / 16:9 / 9:16 / 4:3 / 3:4 / 3:2 / 2:3 / 4:5 / 5:4 / 21:9，Nano Banana 2.1 等还支持 4:1 / 1:4 / 8:1 / 1:8）、分辨率 1K / 2K / 4K、输出格式、Google 搜索接地
- **OpenAI Images**：尺寸（gpt-image-2 / 2.5 可填任意 16 倍数分辨率）、画质（含 xhigh / max）、背景、输出格式、内容审核

## Key 与安全

- **API Key 只存在浏览器 localStorage**，不写任何服务端文件，每个渠道各存一份。
- 生成请求由**本机服务**发出（`POST /api/projects/<pid>/generate`），Key 只在内存里转发给上游。这样既绕开 OpenAI 没有 CORS、中转地址五花八门的问题，也让服务端能直接归档。
- 本机服务默认只监听 `127.0.0.1`，不会变成局域网里的开放代理；确实需要时用 `HOST` 环境变量覆盖。
- Base URL 只接受 `http` / `https`。

## 快速开始

```bash
npm install
npm run build      # 构建前端到 dist/
npm start          # 归档 API + 同源代理，自动开浏览器
```

打开后点右上角的接入设置，填对应渠道的 API Key 即可。

### 开发模式（热更新）

```bash
npm start          # 终端 1：归档 API + 代理（9119）
npm run dev        # 终端 2：Vite dev server（5173，自动代理 /api 与 /v1）
```

改前端用 `npm run dev` 更快；改 `serve.js` / `lib/providers.js` 需重启 `npm start`。发布前跑 `npm run build`。

### 测试

```bash
npm test           # node --test：用本地假上游逐协议校验请求构造与响应解析
```

## 目录结构

```
web/
  index.html              Vite 入口（首帧前套用主题，避免闪烁）
  src/
    main.jsx              入口（字体、React Flow 样式）
    App.jsx               布局外壳与 Esc 层级
    store.js              zustand 状态（渠道 / 参数 / 生成 / 归档 / 分支 / 主题）
    api.js                接口封装（/api/*）
    catalog.js            渠道与模型目录、参数表单定义
    theme.css             明暗双主题令牌 + 组件基元 + React Flow 覆盖
    components/
      Canvas.jsx          画布：React Flow + dagre 布局 + 位置持久化
      ImageNode.jsx       节点卡片（含生成中的占位卡）
      CommandBar.jsx      底部悬浮命令栏
      ModelPicker.jsx     模型选择器（渠道 + 模型 + 自定义 ID）
      ParamsDrawer.jsx    参数抽屉（按协议）
      SettingsSheet.jsx   接入设置（各渠道 Key / Base URL）
      Inspector.jsx       节点检查器
      Lightbox.jsx        全屏看图 / 与父节点对比
      TopBar.jsx          顶部两座浮岛
      ProjectSwitcher.jsx 项目切换 / 新建 / 改名 / 删除
      Toast.jsx           提示条
lib/providers.js          协议适配层：五种协议 → 统一返回
serve.js                  本地服务：dist/ + /api 归档 + /v1 代理
proxy.js                  纯 CORS 代理（供双击静态文件场景）
tests/providers.test.js   协议适配测试
vite.config.mjs           Vite 配置（root=web，outDir=../dist，dev 代理）
docs/                     README 截图
output/                   生成图片归档（已 gitignore）
  projects.json           项目清单
  projects/<pid>/         每个项目的 tree.json 与图片
  .trash/                 已删除的项目（可手动恢复）
```

## 归档 API（serve.js 提供）

| 端点 | 说明 |
|------|------|
| `GET /api/health` | 健康检查，返回支持的协议与监听地址 |
| `GET /api/projects` | 项目列表（含节点数与封面） |
| `POST /api/projects` | 新建项目。body：`{name, note}` |
| `PATCH /api/projects/<pid>` | 改名 / 更新说明。body：`{name?, note?}` |
| `DELETE /api/projects/<pid>` | 把项目目录移到 `output/.trash/`（最后一个项目不可删） |
| `POST /api/projects/<pid>/generate` | **生成并归档**。body：`{protocol, baseUrl, apiKey, model, prompt, refs, params, parentId}`；`refs` 支持 `{nodeId}` / `{dataUrl}` / `{url}`，最多 14 张 |
| `POST /api/projects/<pid>/save` | 只归档一张已有图片。body：`{mode, prompt, params, parentId, imageBase64 \| imageUrl}` |
| `GET /api/projects/<pid>/tree` | 返回该项目的全部节点（时间树索引） |
| `GET /api/projects/<pid>/image/<id>` | 返回节点图片（本地永久，不随 CDN 过期） |
| `DELETE /api/projects/<pid>/node/<id>` | 从树中移除节点（仅移除索引，磁盘文件保留，避免破坏其它分支） |
| `GET /output/` | 所有项目的归档浏览页 |

旧版端点（`/api/tree`、`/api/save`、`/api/image/<id>`、`/api/node/<id>`）仍然可用，自动映射到第一个项目；旧归档里没有 `provider / protocol / model` 字段的节点照常显示。

## 协议适配（lib/providers.js）

五种协议共用一个入口：

```js
const { images, text, revisedPrompt, usage, upstream } = await generate({
  protocol, baseUrl, apiKey, model, prompt, images, params, timeoutMs,
});
```

- `sensenova` — `/images/generations`、`/images/edits`，`Authorization: Bearer`
- `openai-images` — `/images/generations`、`/images/edits`（先发 JSON `images[].image_url`，被拒时用 multipart `image[]` 兜底；鉴权失败不重试）
- `openai-chat` — `/chat/completions`，从 `message.images` 或 `content[]` 里取图
- `gemini-interactions` — `POST /v1beta/interactions`，`x-goog-api-key` + `Api-Revision`，从 `steps[].content[]` 取图
- `gemini-generatecontent` — `POST /v1beta/models/{model}:generateContent`，`responseModalities: ['TEXT','IMAGE']`

统一处理：错误信息归一（401 / 429 / 安全拦截可读化）、超时、`n > 1` 时并发 fan-out、Base URL 校验。

## 端口

默认 `9119`（服务与代理）。可用环境变量改：`PORT=8080 npm start`。
dev 模式 Vite 默认 `5173`。

## License

MIT License. See [LICENSE](LICENSE).

采用 MIT 许可证，见 [LICENSE](LICENSE)。**英文版为正式文本（authoritative）**，中文参考译文见 [LICENSE.zh-CN.md](LICENSE.zh-CN.md)；如两者有歧义，以英文版为准。

Copyright (c) 2026 Chuyuxuan0v0
