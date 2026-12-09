# Changelog

All notable changes to this project are documented in this file.

The format is based on [Keep a Changelog 1.1.0](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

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
