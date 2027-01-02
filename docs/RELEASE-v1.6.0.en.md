# Release Notes — v1.6.0

> Full release notes for **v1.6.0**. Chinese version: [RELEASE-v1.6.0.md](RELEASE-v1.6.0.md). Package filename: `siyuan-plugin-ai-chat-v1.6.0.zip`.

---

## Release Metadata

| Field | Value |
|---|---|
| **Tag** | `1.6.0` |
| **Release title** | `1.6.0 — Token Usage Stats, Independent Ledger, About Page & Update Checker` |
| **Asset** | `siyuan-plugin-ai-chat-v1.6.0.zip` (101.6 KB) |
| **License** | MIT License (Copyright (c) 2027 HaiSeaman) |

---

## Highlights

**v1.6.0** focuses on usage transparency and project polish: every AI reply (chat and image generation) now displays its input/output/total tokens in the bottom-right corner; a new **Usage Stats** drawer tracks all-time consumption across day/week/month/year and per-model breakdowns in an independent ledger; and a new **About** drawer provides plugin details, **HaiSeaman** attribution, **MIT License** terms, and in-app GitHub release checking.

### 1. Per-Message Token Usage Badge

- **Clean placement**: Text replies display `入 X · 出 Y · 总 Z` on the same row to the right of `Copy / Insert / Save as new note`; image replies show it right-aligned on its own row under the card.
- **Readable & narrow-dock safe**: Tabular numerals with thousands separators wrap gracefully on narrow viewports without crowding action buttons.
- **Estimation fallback & tooltip**: When an endpoint omits real usage, local character-based estimation fills in with a leading `~` (image generation without returned usage estimates prompt input only with output set to `0`). Hovering shows exact vs. estimated status plus cache read/write and reasoning token details.
- **Persisted in history**: Per-message `usage` is stored in `sessions.json` so counts remain visible when reopening past chats.

### 2. Usage Stats Drawer (Time & Model Dimensions)

- **Top-bar bar-chart icon**: Added a `28px × 28px` stats button between **Templates** and **Settings** using its own `.icon-btn.stats` class (never colliding with `.gear`).
- **Independent ledger (`usage.json`)**: Aggregates counts by local calendar date and `API name · model`, storing no message text. Survives the 30-session cap and clearing/deleting chat history.
- **All-time summary card**: Immediately displays total tokens across all recorded history, input/output split, total request count, today's total, image/estimated counts, and a dual-color ratio bar.
- **Day / Week / Month / Year table**:
  - `Day`: last 14 days
  - `Week`: last 8 weeks (Monday–Sunday)
  - `Month`: last 12 months
  - `Year`: every recorded year (always includes the current year)
  - When records exist outside the active window, the footer shows both the window subtotal and out-of-window count, followed by a bold **All-time total** row that accumulates every recorded year.
- **Model breakdown**: Ranked by `API name · model` (distinguishing identical model names across different providers), toggleable between `Current window` and `All time`, with share percentages, dual-color bars, and input/output/request counts.
- **Safe reset**: Inline two-step confirmation for clearing stats.
- **Full coverage**: Tracks regular chat, multi-round MCP tool loops, image generation, and image prompt optimization.

### 3. Provider Usage Parsing & Reliability Fixes

- **OpenAI-compatible**: Sends `stream_options: { include_usage: true }` by default, parses trailing `choices: []` usage plus cached/reasoning details, auto-retries once without `stream_options` if an older proxy rejects it before emitting output, and updates fields individually so split usage chunks do not zero out earlier values.
- **Anthropic native**: Merges `message_start` and `message_delta` by overwriting fields rather than summing (preventing double-counted output tokens), including `cache_read_input_tokens` and `cache_creation_input_tokens`.
- **Gemini native**: Parses `usageMetadata` and adapts whether `candidatesTokenCount` includes `thoughtsTokenCount`, avoiding double counting or undercounting.
- **Async message-reference guard**: Locks the target assistant message reference before starting chat or image requests so late usage updates never bleed into a newly opened chat.
- **Date validation & type check**: Validates real calendar dates in both `recordUsage` and `normalizeUsageStore`; fixed the `activeHandle` TypeScript narrowing error in `ChatPanel.svelte`.

### 4. About Drawer & MIT License

- **Top-bar `ⓘ` icon**: Placed immediately to the right of **Settings** with its own `.icon-btn.about` class, opening a full-height drawer with a fixed bottom action bar.
- **Complete info**: Plugin name, version badge (single source from `plugin.json`), feature overview, author **HaiSeaman**, plain-language **MIT License** summary, and repository URL `https://github.com/HaiSeaman/BB-siyuan`.
- **In-app update check**: Queries `https://api.github.com/repos/HaiSeaman/BB-siyuan/releases/latest` via `fetchOnce` (with `User-Agent` and 15s timeout), compares versions using SemVer rules (`1.10.0 > 1.2.0`, stable > prerelease), and displays results exclusively in an inline alert card (update available + plain-text notes, up to date, no release yet on 404, or rate-limit/network error).
- **Fixed bottom action bar order**: `Project URL` → `Check for updates` → `Update` (shown only when a newer release exists, validated to `http/https`) → right-aligned `Confirm` (closes the drawer).
- **Repository license & metadata**: Added root `LICENSE` (MIT), updated `plugin.json` (`author: "HaiSeaman"`, `url: "https://github.com/HaiSeaman/BB-siyuan"`), and aligned bilingual README license and SiYuan S3/WebDAV sync notes.

### 5. Docs, Verification & Packaging

- **Sync verification**: Confirmed all plugin data (including `usage.json`) lives under SiYuan's standard `data/storage/petal/siyuan-plugin-ai-chat/` folder and syncs by default with SiYuan's encrypted S3 / WebDAV sync.
- **Docs updated**: Bilingual README, Architecture, Changelog, Testing, and Release v1.6.0 notes.
- **Verification**:
  - `npm run build` passed (`dist/index.js 263.73 kB`, `dist/index.css 76.73 kB`)
  - `npx svelte-check --threshold error`: **0 errors, 0 warnings**
  - `npm test`: **`55` test files / `1613` assertions passing** (new: `usage.test.mjs` 38, `panel-usage.test.mjs` 13, `about.test.mjs` 26, `panel-about.test.mjs` 12)
  - Artifact: `siyuan-plugin-ai-chat-v1.6.0.zip` (101.6 KB, `plugin.json` at zip root)

### Upgrade Notes

- Install the zip over your existing plugin; APIs, templates, MCP servers, history, and images are preserved.
- Earlier conversations stored no token usage, so stats begin accumulating from new chat and image requests after upgrading.
