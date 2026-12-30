# Release Notes — v1.5.0

> Full release notes for **v1.5.0**. Chinese version: [RELEASE-v1.5.0.md](RELEASE-v1.5.0.md). Package filename: `siyuan-plugin-ai-chat-v1.5.0.zip`.

---

## Release Metadata

| Field | Value |
|---|---|
| **Tag** | `1.5.0` |
| **Release title** | `v1.5.0 — Refined UI, One-Click SiYuan Note Sync, Vision Chat & Hardening` |
| **Asset** | `siyuan-plugin-ai-chat-v1.5.0.zip` |

---

## Highlights

**v1.5.0** upgrades both the surface and the core: the main panel and settings drawers are redesigned to sit quietly inside SiYuan's 400px sidebar, the loop between external AI APIs and SiYuan notes is now closed with one-click actions, Vision image chat is built in across all three protocols, and key security, protocol, and cross-platform bugs are fixed.

### 1. Redesigned UI & Layout (Scheme A)

- **Calmer main panel**: Removed the persistent top template bar and duplicate template banners; moved the compact MCP status line above the composer; centered the empty state with quick template buttons.
- **Unified composer shell**: Borderless auto-growing textarea inside a single rounded shell with a `Chat | Image` segmented switch. **Chat mode** stays minimal (thinking level + `Quote ▾`); **Image mode** reveals `Image folder / Upload / 2K / 16:9 / Polish`, keeping calculated pixel sizes in dropdown footers and tooltips.
- **Full-height drawers & master-detail settings**: Settings, Templates, MCP, and History now cover the full panel height (up to `460px` wide) instead of exposing the chat composer underneath. Settings splits into **`APIs & Models`** and **`Parameters`** tabs with a clean service list, API key visibility toggle, and single-row model entries (checkbox + click-to-switch + type badge + `⋯` overflow menu).
- **Theme & narrow-dock fixes**: Scoped `--ai-*` tokens adapt to light and dark SiYuan themes; eliminated sub-11px text and clashing hardcoded amber/orange accents; fixed the collapsed top-bar status dot, narrow dropdown clipping, and drawer slide-in ghosting.
- **Consistent secondary drawers**: Unified `Edit / Delete` labels, back headers, inline SVG icons, and inline delete confirmation cards across Templates and MCP.

### 2. Closed Loop with SiYuan Notes

- **Text replies → Notes**: Added **`Insert into note`** (cursor first, `appendBlock` fallback) and **`Save as new note`** (`/api/filetree/createDocWithMd`).
- **Generated images → Notes**: Added **`Insert into note`** on image cards, uploading images to SiYuan `assets/` via `/api/asset/upload` and inserting standard Markdown image links on both desktop and mobile.
- **Explicit context quoting**: Added a **`Quote ▾`** menu (`Quote selection`, `Quote current doc`) showing an estimated token count and removable chip — sent only when explicitly attached.
- **Nested context menu with selection**: Right-click menu items are grouped under an **`AI Generate`** submenu and carry selected editor text straight into the panel or template.

### 3. Vision Chat Support

- **`Quote ▾ → Attach image (Vision)`** attaches PNG/JPG/WEBP images in chat mode for multimodal models across OpenAI (`image_url`), Anthropic (`image` base64), and Gemini (`inlineData`). Images are encoded at request time only and never persisted into `sessions.json`.

### 4. Security, Reliability & Protocol Hardening

- **Error propagation & UTF-8 flushing**: `streamViaNative` buffers non-2xx bodies (up to 2KB) so human-readable error rules work on desktop; `streamViaFetch` flushes trailing `TextDecoder` bytes.
- **Binary image guard on mobile**: The kernel forwardProxy channel rejects binary `image/*` responses instead of corrupting them via UTF-8 decoding.
- **Path traversal & XSS defense**: Added `safeImageRel()` restricting storage paths to single-level `images/` filenames; upgraded `sanitizeHtml` from regex to a `DOMParser` allowlist sanitizer.
- **MCP write confirmation & leak fixes**: Wired `isWriteLike()` inline confirmation (`Allow once / Reject`); fixed timer leaks in `mcp-sse.ts`, guarded `error` callbacks with `isCurrent()` in `mcp-stdio.ts`, and updated `clientInfo.version` to `1.5.0`.
- **Reliable persistence**: Added `flushSettings()` on `onunload` / `onDestroy` / `visibilitychange`; surfaced `saveData` failures as visible notices; removed the hardcoded LAN default `baseURL` (`192.168.1.8`).
- **Protocol & image fixes**: URL-encoded Gemini model IDs, merged consecutive `user` turns, omitted `thinkingConfig` on `off`; switched OpenAI `o*`/`gpt-5` to `max_completion_tokens`; surfaced malformed tool JSON as `argsError` instead of executing `{}`; escaped multipart filenames and added collision-proof suffixes to `imageFileName`; auto-retried image generation without `response_format` on 400; transcoded non-PNG clipboard fallbacks via `<canvas>`; pruned stale `refThumbs`.
- **Cross-platform & cleanup**: `isWindowsHost()` checks drive-letter paths before UA strings; `migrate.ts` reuses `SIZES`/`RATIOS` from `image.ts`; `tokens.ts` estimates CJK and ASCII separately.

### 5. Docs & Tests

- Bilingual README, Architecture, Testing, Changelog, and Release docs updated to **1.5.0**.
- **`51` test files / `1524` assertions passing** (including cross-platform `panel-realpath.test.mjs` and new `hardening-and-bridge.test.mjs`), `svelte-check` **0 errors, 0 warnings**.

### Upgrade Notes

- Install the zip over your existing plugin; APIs, templates, MCP servers, and history are preserved.
- Starting in v1.5.0, the plugin supports **explicit user-initiated writes** (clicking Insert/Save as note, or approving an MCP write tool). It still never silently modifies your notes.
