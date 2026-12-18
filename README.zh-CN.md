# 图像创作台 · 多模型生图与时间树归档

[![License: MIT](https://img.shields.io/badge/License-MIT-4c82fb.svg)](LICENSE)

[English](README.md) · **中文**

图像创作台把每次生成和编辑连成一棵树。选一张旧图，就能从那里继续改，原图和其他版本都保留。支持商汤 SenseNova、Gemini、GPT Image 和兼容中转。

![浅色画布：从同一张窗边插画分出雪山和火焰山两个版本](docs/demo.png)

**本地保存，远程生成。** 图片保存在项目目录，SQLite 记录提示词、参数、任务状态和图片之间的关系。生成时，本机服务会把提示词和参考图发给你选定的渠道。

[快速开始](#快速开始) · [渠道与协议](#渠道与协议) · [归档迁移与备份](#归档迁移与备份) · [更新记录](CHANGELOG.md) · [平台介绍](docs/platform-intro.md)

## 快速开始

需要 **Node.js 22.13 或更高版本**，推荐 Node 24。旧版用户请先停服并[备份整个 `output/` 目录](#归档迁移与备份)，首次启动会自动迁移。

```bash
git clone https://github.com/Chuyuxuan0v0/sensenova-image-studio.git
cd sensenova-image-studio
npm ci
npm run build
npm start
```

1. 打开 [本地创作台](http://127.0.0.1:9119/)，点右上角齿轮进入「接入设置」。
2. 选择渠道，填入自己的 API Key，点「保存并使用」。新安装默认选中 **SenseNova U1.6 Lite**。
3. 在底部输入提示词，点「生成」或按 `Ctrl + Enter`（macOS 用 `⌘ + Enter`）。生成和编辑会消耗所选渠道的额度。

![接入设置：配置渠道、默认模型和 API Key，或导入导出配置](docs/ui-settings.jpg)

## 从一张图开始

- **调整参数**：点击模型旁的尺寸和格式，设置分辨率、输出格式或自修正。输入区会随文字换行和窗口宽度自动伸缩。
- **尝试另一种改法**：选中节点，点「基于此编辑」。参考图和提示词会自动填好；修改描述后点「开始编辑」，结果会挂在原节点下。也可以直接粘贴图片或拖到画布上。
- **找回结果**：右上角「生成记录」显示当前项目最近 100 条任务。点结果编号可跳回仍在画布上的节点，打开大图可与父节点对比。

下图从 U1.5 的历史节点 `n2` 开分支，再切换到 U1.6 Lite 准备编辑。节点标签表示当时使用的模型，底部选择器决定下一次请求使用的模型。

![以 n2 为参考图，在新版提示词栏中准备编辑](docs/ui-light.jpg)

<details>
<summary>查看深色画布和节点检查器</summary>

![深色画布中的分支与缩略地图](docs/ui-overview.jpg)

![节点检查器中的提示词、参考图和父节点对比入口](docs/ui-inspector.jpg)

</details>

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

通过「接入设置」新建、复制或停用渠道。每个渠道独立设置模型列表、默认模型和密钥。「保存并使用」会切到该渠道。模型选择器可搜索或添加自定义 ID，生成参数按渠道与模型在浏览器中保存。兼容的 OpenAI 和 Gemini 接口支持读取模型列表，列表成功返回只代表查询可用。复制或导出配置均不带密钥，导入时新建渠道。

- **SenseNova**：`sensenova-u1.6-lite`（新安装默认），`sensenova-u1.5-lite`
- **Nano Banana**：`gemini-nano-banana-2.1`、`gemini-3.1-flash-image`、`gemini-3.1-flash-lite-image`、`gemini-3-pro-image`、`gemini-2.5-flash-image`
- **GPT Image**：`gpt-image-2.5-sunburst`、`gpt-image-2.5-flare`、`gpt-image-2`、`gpt-image-1.5`、`gpt-image-1-mini`、`chatgpt-image-latest`

参数抽屉按协议换表单：

- **SenseNova**：尺寸、输出格式、返回方式、官方水印、Prompt 润色。U1.6 Lite 默认开启自修正，单次生成 1 张，编辑可传 1 至 5 张参考图。尺寸支持 `auto` 或 `宽x高`，两边均为 512 到 4096 的 32 倍数，长宽比不超过 3:1
- **Gemini**：比例（1:1 / 16:9 / 9:16 / 4:3 / 3:4 / 3:2 / 2:3 / 4:5 / 5:4 / 21:9，Nano Banana 2.1 等还支持 4:1 / 1:4 / 8:1 / 1:8）、分辨率 1K / 2K / 4K、输出格式、Google 搜索接地
- **OpenAI Images**：尺寸（gpt-image-2 / 2.5 可填任意 16 倍数分辨率）、画质（含 xhigh / max）、背景、输出格式、内容审核

![U1.6 Lite 参数面板：自定义尺寸、输出格式、水印、提示词润色和自修正](docs/ui-params.jpg)

## Key 与安全

- **API Key 只存在浏览器 localStorage**，不写任何服务端文件，每个渠道各存一份。
- 生成请求由**本机服务**发出（`POST /api/projects/<pid>/generate`），Key 只在内存里转发给上游。这样既绕开 OpenAI 没有 CORS、中转地址五花八门的问题，也让服务端能直接归档。
- 本机服务默认只监听 `127.0.0.1`，不会变成局域网里的开放代理；确实需要时用 `HOST` 环境变量覆盖。
- Base URL 只接受 `http` / `https`。

## 归档迁移与备份

使用 Node.js 22.13 或更高版本，推荐 Node 24。升级前先关闭服务，复制整个 `output/` 目录。首次启动会把已有项目和节点导入 `output/studio.db`。原始 JSON 保留为迁移时的快照，此后不再同步。图片仍按项目存放在磁盘。极早版本的根目录图片会复制到 `projects/p1/`。

日常备份和恢复应在停服后整体复制目录，包含数据库、可能存在的 WAL 文件和图片。旧版程序只能识别原始 JSON，回退时请使用升级前的完整备份。密钥保存在浏览器中，数据库备份不包含密钥。删除项目会移动目录并在数据库内标记删除，手动恢复需同时还原目录及清除对应的 `projects.trashed` 标记。

## 本地开发

### 开发模式（热更新）

```bash
npm start          # 终端 1：归档 API + 代理（9119）
npm run dev        # 终端 2：Vite dev server（5173，自动代理 /api 与 /v1）
```

改前端用 `npm run dev` 更快；改 `serve.js` / `lib/providers.js` 需重启 `npm start`。发布前跑 `npm run build`。

### 测试

```bash
npm run check      # 格式、Lint、类型检查、离线测试和构建
npm run test:e2e   # 构建后运行，使用 Chrome 或已安装的 Playwright Chromium
npm test           # node --test：用本地假上游逐协议校验请求构造与响应解析
```

可选的 `npm run verify:sensenova` 在临时目录执行一次真实文生图和一次编辑，会消耗额度。使用环境变量 `SENSENOVA_API_KEY` 或终端隐藏输入。自动化测试不运行该命令。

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
    features/settings/    渠道配置、模型发现与导入导出
    features/tasks/       项目生成记录与节点跳转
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
lib/archive.js            SQLite 迁移、项目与节点、任务记录
lib/provider-settings.js  渠道校验与版本冲突处理
shared/providers.mjs      前后端共用的模型与协议定义
lib/providers.js          协议适配层：五种协议 → 统一返回
serve.js                  Fastify 服务：dist/ + /api 归档 + /v1 代理
proxy.js                  纯 CORS 代理（供双击静态文件场景）
tests/                    归档、协议与服务端测试
e2e/                      Playwright 浏览器测试
vite.config.mjs           Vite 配置（root=web，outDir=../dist，dev 代理）
docs/                     README 截图
output/                   生成图片归档（已 gitignore）
  studio.db               SQLite 项目、节点、任务与非密钥渠道配置
  projects/<pid>/         每个项目的图片与旧 JSON 快照
  .trash/                 已删除的项目（可手动恢复）
```

## 归档 API（serve.js 提供）

| 端点 | 说明 |
|------|------|
| `GET /api/projects/<pid>/tasks` | 最近 100 条任务状态与结果节点 |
| `GET /api/providers`、`PUT /api/providers` | 非密钥配置与版本号，版本冲突返回 409 |
| `POST /api/providers/models` | 读取兼容的模型列表 |
| `GET /api/health` | 健康检查，返回支持的协议与监听地址 |
| `GET /api/projects` | 项目列表（含节点数与封面） |
| `POST /api/projects` | 新建项目。body：`{name, note}` |
| `PATCH /api/projects/<pid>` | 改名 / 更新说明。body：`{name?, note?}` |
| `DELETE /api/projects/<pid>` | 把项目目录移到 `output/.trash/`（最后一个项目不可删） |
| `POST /api/projects/<pid>/generate` | **生成并归档**。body：`{protocol, baseUrl, apiKey, model, prompt, refs, params, parentId}`；`refs` 支持 `{nodeId}` / `{dataUrl}` / `{url}`，通常最多 14 张，U1.6 Lite 最多 5 张 |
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
