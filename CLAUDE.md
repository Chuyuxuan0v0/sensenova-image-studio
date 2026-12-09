# CLAUDE.md

Guidance for working in this repository. English is authoritative; the UI itself is Chinese.

## What this is

A local image-generation studio for SenseNova / Nano Banana (Gemini) / GPT Image / OpenAI-compatible relays: text-to-image and image editing, every result archived locally, with a branching time tree (React Flow canvas). Two parts:

- `web/` — React 19 + Vite + Tailwind 4 front-end (builds into `dist/`)
- `serve.js` — Node CommonJS server: serves `dist/`, the `/api/*` archive, and a same-origin `/v1/*` proxy to the SenseNova upstream

## Commands

| Command | What it does |
|---|---|
| `npm start` | Production server on 127.0.0.1:9119 (archive API + dist/ + proxy); opens the browser |
| `npm run dev` | Vite dev server on 5173 with hot reload; proxies `/api` and `/v1` to 9119 |
| `npm run build` | Build the front-end into `dist/` |
| `npm test` | `node --test` (runs `tests/*.test.js`) |
| `npm run lint` / `lint:fix` | ESLint |
| `npm run format` / `format:check` | Prettier — formatting is owned by Prettier, never hand-format |
| `npm run check` | format:check + lint + test, the local pre-push gate |
| `npm run proxy` | Legacy standalone CORS proxy. **Port-clashes with `npm start` (both 9119); never run both** |

Both ports (5173/9119) are commonly occupied by dev servers on this machine; tests always use ephemeral ports, so `npm test` works regardless. Changes to `serve.js` or `lib/providers.js` require restarting `npm start`.

## Architecture

- `serve.js` (CommonJS) — HTTP surface: `/api/projects*` (CRUD + per-project generate/save/tree/image/node), legacy `/api/tree|save|image|node` mapped to the first project, `/v1/*` upstream proxy (hardcoded `token.sensenova.cn`), `/output/` archive browser, static + SPA fallback. Module-load constants read env: `PORT`, `HOST`, `SENSENOVA_OUT_DIR`, `SENSENOVA_MAX_BODY_BYTES`.
- `lib/providers.js` (CommonJS) — five protocol adapters (`sensenova`, `openai-images`, `openai-chat`, `gemini-interactions`, `gemini-generatecontent`) behind one `generate()` with one return shape; `ProviderError` normalizes 401/429/safety-block errors; `normalizeBaseUrl` restricts base URLs to http/https.
- `web/src/` (ESM/JSX) — `store.js` (zustand: channels / params / generation / archive / branching / theme), `api.js` (fetch client), `catalog.js` (channel + model catalogue, param schemas, `describeParams` / `shortParamTag` / `modelLabel`), `components/` (Canvas, ImageNode, CommandBar, ModelPicker, ParamsDrawer, SettingsSheet, Inspector, Lightbox, TopBar, ProjectSwitcher, Toast).
- `output/` (gitignored) — `projects.json` index, `projects/<pid>/` per-project `tree.json` + images, `.trash/` for deleted projects.
- `proxy.js` — legacy standalone proxy, near-duplicate of serve.js's built-in `/v1` handler; kept only for opening static files directly.

## Invariants (never break)

- API keys live only in browser localStorage (one per channel) and are forwarded to the upstream from server memory only — never persisted server-side, never logged.
- The server binds 127.0.0.1 by default; keep it that way unless the user explicitly asks otherwise.
- Upstream `baseUrl` must be http/https (`normalizeBaseUrl` enforces this).
- Project DELETE moves the directory to `output/.trash/` (recoverable by hand); the last project cannot be deleted.
- Node DELETE removes only the tree entry; the image file stays on disk because other branches reference it.
- Id-bearing routes match `[\w-]+` and file serving is guarded by `normalize + startsWith` — these are the path-traversal defenses, covered by tests.
- `/output/` HTML interpolates user data through `escHtml`.

## Testing patterns

- Tests run under `node --test` (flat `test()` + `node:assert/strict`); no framework.
- `tests/providers.test.js` — protocol adapters against a local fake upstream (`startUpstream` records requests and returns canned shapes).
- `tests/serve.test.js` — archive API end-to-end via the `withServer(fn, {maxBodyBytes})` helper: fresh `mkdtemp` dir → set `SENSENOVA_OUT_DIR` → **purge `require.cache[require.resolve('../serve.js')]`** (serve.js reads env at module load) → `createServer()` → `listen(0, '127.0.0.1')` → real `fetch` → cleanup in `finally`. Fresh dirs auto-seed project `p1`.
- Path-traversal cases must use raw `http.request` (fetch normalizes `..`); the server decodes `%2f` itself.
- No test ever hits the real network: the `/v1` proxy's upstream host is hardcoded, so only its CORS preflight is tested. Keep it that way.

## Conventions

- `.js` = CommonJS (no `"type"` in package.json), `.mjs` = ESM, `web/src` = ESM/JSX. Don't "fix" this split.
- Formatting belongs to Prettier, correctness to ESLint; `eslint-config-prettier` is last in the flat config for a reason.
- UI labels are Chinese; docs are bilingual — edit `README.md` and `README.zh-CN.md` together (English is authoritative).
- Commit messages: conventional (`feat:` / `fix:` / `docs:` / `chore:` / `test:` / `style:` / `ci:`).
- User-facing changes add an entry under `## [Unreleased]` in `CHANGELOG.md`. Releasing = bump the version in package.json, date the changelog heading, `git tag -a vX.Y.Z`.
- New test files go in `tests/` (`node --test` auto-discovers `**/*.test.js` outside node_modules).
