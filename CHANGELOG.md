# Changelog

All notable changes to this project are documented in this file.

The format is based on [Keep a Changelog 1.1.0](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added

- SenseNova U1.6 Lite 文生图与编辑支持自修正、自定义尺寸和最多 5 张参考图，每次生成 1 张。保留 U1.5 Lite。
- SQLite 自动导入旧项目和节点，原图仍按项目存放。生成记录显示任务状态与结果节点。
- 渠道支持新增、复制、启停、删除、自定义模型和无密钥导入导出。兼容渠道可读取模型列表。

### Changed

- API 使用 Fastify，供应商配置由 Zod 校验。旧 JSON 仅用于首次迁移，日常备份请停服复制整个 output 目录。
- 接入设置会自动定位当前渠道，并在中转渠道缺少 Base URL 时明确提示。
- 参数抽屉的下拉框改为自定义圆角下拉框；SenseNova 官方水印默认关闭且仍可手动开启；托管模式或 URL 带 `?brand=ftk` 时启用 Fanttik Desktop 品牌配色。

### Fixed

- 并发生成和保存使用事务分配节点编号，移除节点后不覆盖保留的图片。
- 按模型与渠道保存参数，修复历史分支的模型被自定义 ID 覆盖的问题。
- 参考图上限不再静默截断：前端在第 15 张时明确拒绝并提示，服务端对超过 14 张的请求返回 400，而不是悄悄丢掉多余的参考图
- 参考图数量在命令栏实时显示（`n/14`），达到上限时以警示色标出
- 参考图上限 14 与单次出图数上限改为具名常量（`MAX_REF_IMAGES` / `MAX_GENERATION_COUNT`），并说明「上游安全上限 10」与「UI 产品上限 4」是两回事

## [2.0.0] - 2026-12-09

### Added

- Multi-channel generation: SenseNova, Nano Banana (Gemini), GPT Image, and OpenAI-compatible relays (images / native Gemini / chat protocols)
- Canvas-first UI with a branching time tree (React Flow): edit from any past node, drag/zoom/pan, minimap, drop an image onto the canvas as a reference
- Local archiving under `output/projects/<id>/` with per-node image files and `tree.json`
- Project API: create, rename (PATCH), delete (DELETE moves the directory to `output/.trash/`); the last project cannot be deleted
- Legacy routes `/api/tree`, `/api/save`, `/api/image/:nid`, `/api/node/:nid` mapped to the first project
- `/output/` archive browser; same-origin `/v1/*` proxy to the SenseNova upstream (standalone via `npm run proxy`)
- Light/dark themes; Chinese UI; bilingual documentation
- Engineering baseline: ESLint + Prettier gates, `tests/serve.test.js` archive-API coverage, CLAUDE.md conventions

[Unreleased]: https://github.com/Chuyuxuan0v0/sensenova-image-studio/compare/v2.0.0...HEAD
[2.0.0]: https://github.com/Chuyuxuan0v0/sensenova-image-studio/releases/tag/v2.0.0
