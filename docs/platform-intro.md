# 图像创作台 · Platform Introduction / 平台介绍

**A local, canvas-first studio for text-to-image and image-to-image generation across SenseNova, Nano Banana, GPT Image and any OpenAI-compatible relay — every result archived on your own disk, every generation kept in a branching time tree.**

**一个跑在本机的「画布优先」生图平台：文生图与图生图（图片编辑）都支持，接入商汤 SenseNova、Google Nano Banana、OpenAI GPT Image 以及任意 OpenAI 兼容中转；所有结果落在自己的磁盘上，每一次生成都留在可分支的时间树里。**

![Demo: one prompt, then edits branching into two variants](demo.png)

---

## 1. What it is / 这是什么

**EN —** The viewport *is* the canvas. There is no separate "gallery" and no "history page": every generation becomes a node in a time tree you can drag, zoom and branch from. A text-to-image run creates a root; an image edit attaches under the node its reference came from, which is how you keep exploring one idea without losing the path that produced it. The studio speaks six channel configurations over five upstream protocols, and the parameter drawer rewrites itself for whichever protocol the active channel uses.

**中文 —** 视口**就是**画布。没有单独的「作品库」，也没有「历史页」：每次生成都是一个节点，落在可拖动、可缩放、可分支的时间树上。文生图生成一个根节点；图片编辑挂在「参考图所属的那个节点」下面，于是同一个想法可以一直往下探索，又不会丢掉产生它的那条路径。平台内置 6 个渠道配置、覆盖 5 种上游协议，参数抽屉会随当前渠道的协议自动换表单。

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
| SenseNova（商汤官方） | SenseNova JSON | `https://token.sensenova.cn/v1` | `sensenova-u1.5-lite` |
| Nano Banana（Google 官方原生） | Gemini Interactions | `https://generativelanguage.googleapis.com` | `gemini-nano-banana-2.1`、`gemini-3.1-flash-image`、`gemini-3.1-flash-lite-image`、`gemini-3-pro-image`、`gemini-2.5-flash-image` |
| GPT Image（OpenAI 官方） | OpenAI Images | `https://api.openai.com/v1` | `gpt-image-2.5-sunburst`、`gpt-image-2.5-flare`、`gpt-image-2`、`gpt-image-1.5`、`gpt-image-1-mini`、`chatgpt-image-latest` |
| 中转 · Images 协议 | OpenAI Images | 自填 | GPT Image + Nano Banana 全系 |
| 中转 · Gemini 原生 | Gemini generateContent | 自填 | Nano Banana 全系 |
| 中转 · Chat 生图 | OpenAI 兼容 Chat | 自填 | Nano Banana 全系 |

Any model id can also be typed by hand into "自定义模型 ID" — useful when a relay exposes a model the catalogue does not know yet.
任何模型 ID 也能手动填进「自定义模型 ID」——中转站上新模型时不用等目录更新。

**Parameter forms per protocol / 各协议的参数表单**

- **SenseNova**: 尺寸（自动 / 2048×2048 / 2720×1536 / 1536×2720 / 1664×2496 / 2496×1664 / 4096×4096）、输出格式、返回方式（base64 / URL）、官方水印、Prompt 润色、数量（≤ 4）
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
| Top-right island / 顶部右浮岛 | Node count, **light/dark toggle**, connection settings, archive link / 节点数、明暗主题切换、接入设置、归档入口 |
| Canvas / 画布 | React Flow time tree: drag, zoom, pan, minimap; drop an image to add a reference / React Flow 时间树：拖拽、缩放、平移、小地图；拖入图片即加参考图 |
| Bottom command bar / 底部命令栏 | Prompt, model picker, parameter summary, count, generate / prompt、模型选择、参数摘要、数量、生成 |
| Right drawers / 右侧抽屉 | Generation parameters, connection settings, node inspector / 生成参数、接入设置、节点检查器 |

Light and dark themes: one click in the top-right island. Dark is a darkroom, light is warm paper. The type system is Lexend + Noto Sans SC + JetBrains Mono, sized for long reading sessions.
明暗双主题：右上角一键切换。深色是暗房，浅色是暖纸白。字体用 Lexend + Noto Sans SC + JetBrains Mono，字号按长时间阅读调过。

---

## 7. Quick start / 快速开始

```bash
npm install
npm run build      # build the frontend into dist/  / 构建前端到 dist/
npm start          # archive API + same-origin proxy on :9119  / 归档 API + 同源代理
```

Open the connection settings (top-right) and paste the API key of the channel you want to use, then pick a model and start generating.
打开右上角的接入设置，填上要用的渠道的 API Key，选好模型就可以开画了。

```bash
npm start          # terminal 1: archive API + proxy (9119)
npm run dev        # terminal 2: Vite dev server (5173, proxies /api and /v1)
npm test           # node --test: 18 protocol cases against a local fake upstream
```

---

## 8. Under the hood / 实现要点

- **One adapter, five protocols.** `lib/providers.js` exposes a single `generate({protocol, baseUrl, apiKey, model, prompt, images, params, timeoutMs})` and normalises every upstream into the same shape: `{images, text, revisedPrompt, usage, upstream}`. Errors (401 / 429 / safety blocks) become readable text; `n > 1` fans out concurrently.
- **The frontend never talks to an upstream.** It only describes "channel + model + parameters"; the protocol translation lives on the server.
- **Legacy stays working.** Old archives without `provider / protocol / model` fields still render, and the old `/api/tree`, `/api/save`, `/api/image/<id>`, `/api/node/<id>` endpoints still map to the first project.
- **Verified against the real upstream.** SenseNova was exercised end-to-end with a live key: text-to-image returned 2720×1536 in 21.8 s, image editing returned 2048×2048 with `image_tokens: 8192`, and `output_format` was confirmed to really control the stored file type. The other channels are covered by the local fake-upstream test suite (18 cases) and have not yet been run against live keys.
