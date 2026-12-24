# Image Studio · Multi-model generation with a branching time tree

[![License: MIT](https://img.shields.io/badge/License-MIT-4c82fb.svg)](LICENSE)

**English** · [中文](README.zh-CN.md)

Image Studio keeps each generation and edit on a branching canvas. Pick an earlier image and try a different edit without overwriting the original or its other variants. Connect SenseNova, Gemini, GPT Image or a compatible relay.

![Two edits of the same illustration: snowy peaks and a volcanic landscape](docs/demo.png)

**Local storage, remote generation.** Images stay in project folders. SQLite tracks prompts, parameters, tasks and the links between images. When you generate or edit, the local server sends your prompt and any reference images to the selected provider.

[Quick start](#quick-start) · [Channels and protocols](#channels-and-protocols) · [Archive migration and backup](#archive-migration-and-backup) · [Changelog](CHANGELOG.md) · [Platform guide](docs/platform-intro.md)

## Quick start

Use **Node.js 22.13 or later** (Node 24 recommended). Upgrading? Stop the server and [back up the entire `output/` directory](#archive-migration-and-backup) before the first launch, which migrates existing archives automatically.

```bash
git clone https://github.com/Chuyuxuan0v0/sensenova-image-studio.git
cd sensenova-image-studio
npm ci
npm run build
npm start
```

1. Open [Image Studio](http://127.0.0.1:9119/) and click the gear in the top right (**接入设置**). The interface is in Chinese.
2. Select a channel, enter your API key and click **保存并使用** (Save and use). Fresh installs default to **SenseNova U1.6 Lite**.
3. Type a prompt at the bottom and click **生成** (Generate) or press `Enter` (`Shift + Enter` for a new line). Generation and editing consume provider quota.

![Connection settings with a channel list, empty API key field and default model selector](docs/ui-settings.jpg)

## Branch from an image

- **Adjust the output.** Click the size and format next to the model to change resolution, file format or self-correction. The prompt box grows as text wraps and adapts to the available width.
- **Try another edit.** Select a node and click **基于此编辑** (Edit from here). Change the prefilled prompt and click **开始编辑** (Start editing). The new image appears under its parent. You can also paste an image or drop it on the canvas.
- **Find a result.** Open **生成记录** (History) in the top right to see the project's last 100 tasks. Click a result ID to revisit a node still on the canvas. Open its preview to compare it with its parent.

Here an older U1.5 result (`n2`) is the reference for a new U1.6 Lite edit. The node shows the model that produced the image. The bottom picker controls the next request.

![Editing from node n2 with the reference and prompt visible in the command bar](docs/ui-light.jpg)

<details>
<summary>Dark canvas and node inspector</summary>

![Dark canvas with branching edits and minimap](docs/ui-overview.jpg)

![Node inspector with prompt, reference image and parent comparison](docs/ui-inspector.jpg)

</details>

## Channels and protocols

A channel is a protocol plus a base URL plus an API key; models hang off the channel. Official channels ship with their base URL prefilled; relay channels are yours to fill in.

| Channel | Protocol | Default base URL | Notes |
|---------|----------|------------------|-------|
| SenseNova | SenseNova JSON | `https://token.sensenova.cn/v1` | SenseNova official |
| Nano Banana | Gemini Interactions | `https://generativelanguage.googleapis.com` | Google official |
| GPT Image | OpenAI Images | `https://api.openai.com/v1` | OpenAI official |
| Relay · Images protocol | OpenAI Images | yours | New API / One API and other OpenAI-compatible relays |
| Relay · native Gemini | Gemini generateContent | yours | The relay passes Gemini's native endpoint through |
| Relay · chat generation | OpenAI-compatible chat | yours | The relay exposes image models on `/chat/completions` |

Use the settings dialog to create, duplicate or disable channels. Each channel has its own model list, default model and key. Save and activate with "保存并使用". The model picker supports search and custom IDs. The browser remembers parameters per channel and model. Compatible OpenAI and Gemini endpoints can list models. Listing a model does not verify generation access. Copies and exports exclude keys. Imports create separate channels.

- **SenseNova**: `sensenova-u1.6-lite` (default on fresh installs), `sensenova-u1.5-lite`
- **Nano Banana**: `gemini-nano-banana-2.1`, `gemini-3.1-flash-image`, `gemini-3.1-flash-lite-image`, `gemini-3-pro-image`, `gemini-2.5-flash-image`
- **GPT Image**: `gpt-image-2.5-sunburst`, `gpt-image-2.5-flare`, `gpt-image-2`, `gpt-image-1.5`, `gpt-image-1-mini`, `chatgpt-image-latest`

The parameter drawer swaps its form per protocol:

- **SenseNova**: size, output format, response format, watermark and prompt extension. U1.6 Lite enables self-correction by default. It generates one image per call and accepts one to five references for edits. Choose `auto` or `WIDTHxHEIGHT` with both dimensions divisible by 32, between 512 and 4096 inclusive, and at most a 3:1 aspect ratio.
- **Gemini**: aspect ratio (1:1 / 16:9 / 9:16 / 4:3 / 3:4 / 3:2 / 2:3 / 4:5 / 5:4 / 21:9, plus 4:1 / 1:4 / 8:1 / 1:8 on Nano Banana 2.1 and friends), 1K / 2K / 4K, output format, Google Search grounding
- **OpenAI Images**: size (gpt-image-2 / 2.5 accept any multiple-of-16 resolution), quality (including xhigh / max), background, output format, moderation

![U1.6 Lite settings: custom size, format, watermark, prompt extension and self-correction](docs/ui-params.jpg)

## Keys and safety

- **API keys live only in browser localStorage**, never in a server-side file, one per channel.
- Generation requests are issued by the **local server** (`POST /api/projects/<pid>/generate`); the key is forwarded to the upstream from memory only. That sidesteps OpenAI's lack of CORS and the variety of relay URLs, and lets the server archive the result directly.
- The server binds to `127.0.0.1` by default so it never becomes an open proxy on your network. Override with the `HOST` environment variable if you really need to.
- Base URLs must be `http` or `https`.

## Archive migration and backup

Use Node.js 22.13 or later, preferably Node 24. Stop the server and copy the entire `output/` directory before upgrading. The first launch imports projects and nodes into `output/studio.db`. Original JSON files stay as snapshots and receive no further writes. Images remain in project folders. Older root-level images are copied into `projects/p1/`.

Stop the server before backing up or restoring the whole directory, including any WAL files. Use the pre-upgrade backup when rolling back to JSON-based versions. Backups exclude browser keys. Project deletion moves the directory to trash and marks the project in SQLite. Manual recovery requires restoring the directory and clearing `projects.trashed` for that project.

## Development

### Development mode (hot reload)

```bash
npm start          # terminal 1: archive API + proxy (9119)
npm run dev        # terminal 2: Vite dev server (5173, proxies /api and /v1)
```

Use `npm run dev` while iterating on the frontend. Changes to `serve.js` or `lib/providers.js` require restarting `npm start`. Run `npm run build` before publishing.

### Tests

```bash
npm run check      # format, lint, typecheck, offline tests and build
npm run test:e2e   # after building, use Chrome or installed Playwright Chromium
npm test           # node --test: checks request construction and response parsing per protocol against a local fake upstream
```

The optional `npm run verify:sensenova` performs one real generation and one edit in a temporary archive. This consumes quota. Provide `SENSENOVA_API_KEY` or use the hidden terminal prompt. Automated tests never run it.

## Project structure

```
web/
  index.html              Vite entry (applies the theme before first paint)
  src/
    main.jsx              entry (fonts, React Flow styles)
    App.jsx               layout shell and Escape layering
    store.js              zustand state (channels / params / generation / archive / branching / theme)
    api.js                API wrappers (/api/*)
    catalog.js            channel and model catalogue, parameter form definitions
    theme.css             light/dark tokens, component primitives, React Flow overrides
    features/settings/    channel profiles, model discovery, import and export
    features/tasks/       project history and navigation to result nodes
    components/
      Canvas.jsx          canvas: React Flow + dagre layout + position persistence
      ImageNode.jsx       node card (including the pending placeholder)
      CommandBar.jsx      floating bottom command bar
      ModelPicker.jsx     model picker (channels, models, custom id)
      ParamsDrawer.jsx    parameter drawer (per protocol)
      SettingsSheet.jsx   connection settings (per-channel key / base URL)
      Inspector.jsx       node inspector
      Lightbox.jsx        full-screen preview / compare with parent
      TopBar.jsx          the two top islands
      ProjectSwitcher.jsx project switch / create / rename / delete
      Toast.jsx           toast
lib/archive.js            SQLite migration, projects, nodes and tasks
lib/provider-settings.js  channel validation and version checks
shared/providers.mjs      shared protocol and model definitions
lib/providers.js          protocol adapters: five protocols, one return shape
serve.js                  Fastify API: dist/ + /api archive + /v1 proxy
proxy.js                  standalone CORS proxy (for opening static files directly)
tests/                    archive, adapter and server tests
e2e/                      Playwright browser tests
vite.config.mjs           Vite config (root=web, outDir=../dist, dev proxy)
docs/                     README screenshots
output/                   archived images (gitignored)
  studio.db               SQLite projects, nodes, tasks and non-secret profiles
  projects/<pid>/         per-project images and legacy JSON snapshots
  .trash/                 deleted projects (restore by hand)
```

## Archive API (served by serve.js)

| Endpoint | Description |
|----------|-------------|
| `GET /api/projects/<pid>/tasks` | Latest 100 tasks and result node IDs |
| `GET /api/providers`, `PUT /api/providers` | Versioned settings excluding keys, returns 409 on conflict |
| `POST /api/providers/models` | List models on compatible endpoints |
| `GET /api/health` | Health check; returns the supported protocols and the bound host |
| `GET /api/projects` | List projects with node counts and cover images |
| `POST /api/projects` | Create a project. Body: `{name, note}` |
| `PATCH /api/projects/<pid>` | Rename / update a project. Body: `{name?, note?}` |
| `DELETE /api/projects/<pid>` | Move a project directory to `output/.trash/` (the last project cannot be deleted) |
| `POST /api/projects/<pid>/generate` | **Generate and archive**. Body: `{protocol, baseUrl, apiKey, model, prompt, refs, params, parentId}`; `refs` accepts `{nodeId}` / `{dataUrl}` / `{url}`, up to 14, or 5 for U1.6 Lite |
| `POST /api/projects/<pid>/save` | Archive an image you already have. Body: `{mode, prompt, params, parentId, imageBase64 \| imageUrl}` |
| `GET /api/projects/<pid>/tree` | Return that project's nodes (its time tree index) |
| `GET /api/projects/<pid>/image/<id>` | Return a node's image (served locally, so it never expires with the CDN) |
| `DELETE /api/projects/<pid>/node/<id>` | Remove a node from the tree (index only; the file stays on disk so other branches keep working) |
| `GET /output/` | Browse all projects' archives |

Legacy endpoints (`/api/tree`, `/api/save`, `/api/image/<id>`, `/api/node/<id>`) still work and map to the first project. Nodes archived by earlier versions have no `provider / protocol / model` fields and still render.

## Protocol adapters (lib/providers.js)

All five protocols share one entry point:

```js
const { images, text, revisedPrompt, usage, upstream } = await generate({
  protocol, baseUrl, apiKey, model, prompt, images, params, timeoutMs,
});
```

- `sensenova`: `/images/generations` and `/images/edits`, `Authorization: Bearer`
- `openai-images`: `/images/generations` and `/images/edits` (JSON `images[].image_url` first, multipart `image[]` as fallback; auth failures are never retried)
- `openai-chat`: `/chat/completions`, reading images out of `message.images` or `content[]`
- `gemini-interactions`: `POST /v1beta/interactions`, `x-goog-api-key` plus `Api-Revision`, reading images from `steps[].content[]`
- `gemini-generatecontent`: `POST /v1beta/models/{model}:generateContent`, `responseModalities: ['TEXT','IMAGE']`

Shared behaviour: normalised errors (401 / 429 / safety blocks become readable), timeouts, concurrent fan-out when `n > 1`, base URL validation.

## Ports

The server and proxy default to `9119`. Override with an environment variable: `PORT=8080 npm start`.
The Vite dev server defaults to `5173`.

## License

MIT License. See [LICENSE](LICENSE).

The English text is authoritative. A Chinese reference translation is in [LICENSE.zh-CN.md](LICENSE.zh-CN.md).

Copyright (c) 2026 Chuyuxuan0v0
