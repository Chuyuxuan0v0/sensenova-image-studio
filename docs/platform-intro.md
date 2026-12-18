# 图像创作台 · Platform Introduction / 平台介绍

**A local, canvas-first studio for text-to-image and image-to-image generation across SenseNova, Nano Banana, GPT Image and any OpenAI-compatible relay — every result archived on your own disk, every generation kept in a branching time tree.**

**一个跑在本机的「画布优先」生图平台：文生图与图生图（图片编辑）都支持，接入商汤 SenseNova、Google Nano Banana、OpenAI GPT Image 以及任意 OpenAI 兼容中转；所有结果落在自己的磁盘上，每一次生成都留在可分支的时间树里。**

![Demo: one prompt, then edits branching into two variants](demo.png)

---

## 1. What it is / 这是什么

**EN —** Each image appears on the canvas as a node. Editing an earlier result adds a branch without replacing its parent. The history dialog shows the last 100 tasks in the current project, including failed and interrupted requests.

**中文 —** 每张图片都是画布上的一个节点。从已有图片继续编辑会新增分支，原图不会被覆盖。右上角「生成记录」可以查看当前项目最近 100 条任务，包括失败和中断的请求。

---

## 2. The two core flows / 两条核心流程

### Text-to-image (文生图)

**EN —** Type a prompt, pick a channel and a model, press `Ctrl` / `⌘` + `Enter`. The local server forwards the request to the upstream, stores the bytes in `output/projects/<id>/`, and drops a new node onto the canvas with the prompt, the parameters and the elapsed time attached.

**中文 —** 输入 prompt，选好渠道与模型，按 `Ctrl` / `⌘` + `Enter`。本机服务把请求转发给上游，把图片字节存进 `output/projects/<id>/`，然后在画布上落一个新节点，带上 prompt、参数与耗时。

### Image-to-image (图生图 / 图片编辑)

**EN —** Drag an image onto the canvas, paste one from the clipboard, or click a node and hit "基于此编辑". The reference image and the prompt are filled in for you, the new result attaches under that node, and the parent stays clickable for a side-by-side comparison in the lightbox. Up to **14 reference images** per request on Nano Banana 2.1; a reference can be sent as a local node id, a data URL or an http URL, so nothing has to be re-uploaded.

**中文 —** 把图片拖进画布、从剪贴板粘贴，或者点一个节点按「基于此编辑」。参考图和 prompt 会自动回填，新结果挂在该节点之下，父节点随时可点，在全屏看图里左右对比。Nano Banana 2.1 单次最多 **14 张参考图**；参考图可以是本地节点 ID、data URL 或 http URL，不必重复上传。

---

## 3. Channels and models / 渠道与模型

A channel = protocol + base URL + API key; models hang off the channel. Official channels ship with their base URL prefilled; relay channels are yours to fill in.

「渠道」= 协议 + Base URL + API Key，模型挂在渠道下。官方渠道的 Base URL 已预填，中转渠道自己填。

| Channel / 渠道 | Protocol / 协议 | Default base URL / 默认 Base URL | Models / 模型 |
|---|---|---|---|
| SenseNova（商汤官方） | SenseNova JSON | `https://token.sensenova.cn/v1` | `sensenova-u1.6-lite` (default / 默认)、`sensenova-u1.5-lite` |
| Nano Banana（Google 官方原生） | Gemini Interactions | `https://generativelanguage.googleapis.com` | `gemini-nano-banana-2.1`、`gemini-3.1-flash-image`、`gemini-3.1-flash-lite-image`、`gemini-3-pro-image`、`gemini-2.5-flash-image` |
| GPT Image（OpenAI 官方） | OpenAI Images | `https://api.openai.com/v1` | `gpt-image-2.5-sunburst`、`gpt-image-2.5-flare`、`gpt-image-2`、`gpt-image-1.5`、`gpt-image-1-mini`、`chatgpt-image-latest` |
| 中转 · Images 协议 | OpenAI Images | 自填 | GPT Image + Nano Banana 全系 |
| 中转 · Gemini 原生 | Gemini generateContent | 自填 | Nano Banana 全系 |
| 中转 · Chat 生图 | OpenAI 兼容 Chat | 自填 | Nano Banana 全系 |

Manage channels in **接入设置**. Select **保存并使用** to activate a channel. Search for models or add a custom ID from the picker. Exported configurations do not contain API keys.

在「接入设置」中管理渠道，点「保存并使用」切换到该渠道。模型选择器可以搜索或添加自定义 ID，导出配置不含 API Key。

![Channel settings / 接入设置](ui-settings.jpg)

**Parameter forms per protocol / 各协议的参数表单**

- **SenseNova U1.6 Lite**: one output, 1–5 references for edits, custom size and self-correction / 单次生成 1 张，编辑支持 1 至 5 张参考图，可设自定义尺寸、输出格式、返回方式、水印、Prompt 润色和自修正。
- **Gemini**: 比例（1:1 / 16:9 / 9:16 / 4:3 / 3:4 / 3:2 / 2:3 / 4:5 / 5:4 / 21:9，Nano Banana 2.1 等还支持 4:1 / 1:4 / 8:1 / 1:8）、分辨率（自动 / 1K / 2K / 4K）、输出格式、Google 搜索接地、数量（≤ 4）
- **OpenAI Images**: 尺寸（gpt-image-2 / 2.5 可填任意 16 倍数分辨率）、画质（auto / low / medium / high / xhigh / max）、背景、输出格式、内容审核、数量（≤ 4）

---

## 4. The branching time tree / 可分支的时间树

**EN —** Every result is a node: the image, the prompt, the parameters, the model, the channel, the elapsed time and the upstream usage. Nodes are laid out by a DAG algorithm, draggable and persisted. Select any node to open the inspector and branch from it; the tree keeps both the old and the new line so you can always go back and try another edit. Deleting a node removes it from the index only — the file stays on disk so the other branches keep working. Each project owns its own tree and archive directory.

**中文 —** 每个结果都是一个节点：图片、prompt、参数、模型、渠道、耗时、上游用量都挂在节点上。节点用 DAG 算法排布，可拖动、位置会持久化。选中任意节点即可打开检查器并从它分支出新线，旧线与新线同时保留，随时能退回去换一种改法。删除节点只删索引，磁盘文件保留，其它分支照常可用。每个项目有独立的时间树与归档目录。

---

## 5. Keys, privacy and safety / Key、隐私与安全

**EN —**

- API keys live **only in browser localStorage**, never in a server-side file, one per channel.
- Generation requests are issued by the **local server** (`POST /api/projects/<pid>/generate`); the key is forwarded to the upstream from memory only. That sidesteps OpenAI's lack of CORS and the variety of relay URLs, and lets the server archive the result directly.
- The server binds to `127.0.0.1` by default so it never becomes an open proxy on your network. Override with the `HOST` environment variable if you really need to.
- Base URLs must be `http` or `https`.
- Archived images are served by the local server, so they never expire with a CDN link.
- Image bytes are typed by their **magic number**, not by the upstream `mime_type` — choosing JPEG really stores a JPEG.

**中文 —**

- API Key **只存在浏览器 localStorage**，不写任何服务端文件，每个渠道各存一份。
- 生成请求由**本机服务**发出（「POST /api/projects/<pid>/generate」），Key 只在内存里转发给上游。既绕开 OpenAI 没有 CORS、中转地址五花八门的问题，也让服务端能直接归档。
- 本机服务默认只监听 `127.0.0.1`，不会变成局域网里的开放代理；确实需要时用 `HOST` 环境变量覆盖。
- Base URL 只接受 `http` / `https`。
- 归档图片由本机服务提供，不会像 CDN 链接那样过期。
- 图片类型按**文件头魔数**判定，不信上游给的 `mime_type`——选了 JPEG 就真的存成 JPEG。

---

## 6. Interface / 界面

| Area / 区域 | Contents / 内容 |
|---|---|
| Top-left island / 顶部左浮岛 | Brand + **project switcher**（新建 / 改名 / 删除）/ 品牌与项目切换器 |
| Top right / 右上角 | Node count, task history, theme, settings and archive / 节点数、生成记录、主题、接入设置与归档 |
| Canvas / 画布 | React Flow time tree: drag, zoom, pan, minimap; drop an image to add a reference / React Flow 时间树：拖拽、缩放、平移、小地图；拖入图片即加参考图 |
| Bottom command bar / 底部命令栏 | Prompt, model picker, parameter summary, count, generate / prompt、模型选择、参数摘要、数量、生成 |
| Right drawers / 右侧抽屉 | Generation parameters and node inspector / 生成参数与节点检查器 |

Light and dark themes: one click in the top-right island. Dark is a darkroom, light is warm paper. The type system is Lexend + Noto Sans SC + JetBrains Mono, sized for long reading sessions.
明暗双主题：右上角一键切换。深色是暗房，浅色是暖纸白。字体用 Lexend + Noto Sans SC + JetBrains Mono，字号按长时间阅读调过。

---

## 7. Quick start / 快速开始

Use Node.js 22.13+ (24 recommended). Before upgrading, stop the server and back up `output/`. The first launch migrates the old JSON index to `output/studio.db`. Images remain in project folders.

需要 Node.js 22.13 及以上版本，推荐 Node 24。升级前请停服并备份整个 `output/`。首次启动会把旧 JSON 索引迁移到 `output/studio.db`，图片继续保存在项目目录。

```bash
npm ci
npm run build
npm start
```

[First run and development](../README.md#quick-start) · [首次使用和本地开发](../README.zh-CN.md#快速开始)

---

## 8. Under the hood / 实现要点

- **One adapter, five protocols.** `lib/providers.js` exposes a single `generate({protocol, baseUrl, apiKey, model, prompt, images, params, timeoutMs})` and normalises every upstream into the same shape: `{images, text, revisedPrompt, usage, upstream}`. Errors (401 / 429 / safety blocks) become readable text; `n > 1` fans out concurrently.
- **The frontend never talks to an upstream.** It only describes "channel + model + parameters"; the protocol translation lives on the server.
- **Legacy stays working.** Old archives without `provider / protocol / model` fields still render, and the old `/api/tree`, `/api/save`, `/api/image/<id>`, `/api/node/<id>` endpoints still map to the first project.
- **Verification.** Run `npm run check` and `npm run test:e2e` for offline checks. The optional `npm run verify:sensenova` makes one real generation and one edit and consumes provider quota. / 常规测试不调用付费接口。可选的商汤实测会执行一次文生图和一次编辑，消耗渠道额度。
