# Chrome Web Store Listing — Yiveno

> Last Updated: 2026-12-24

<!-- 开发者向：上架草稿本，与 extension/public/manifest.json 同步维护。商店用户向文案仅美式英语。 -->
<!-- 同包双店：Edge Add-ons 见根目录 EDGEADDONS.md（ADR-020）。打 ZIP：`cd extension && bun run pack:store`（源=仓库根 dist-prod/）。 -->
<!-- 维护注记（非审核文案 · ADR-030）：页面注入脚本若从「仅划词 / 用户发起的 Capture 浮层」扩展为「旧痕迹轻提示胶囊 / 阅读时回响」在未保存浏览中主动浮现，必须同批修订本文件 Single Purpose 与 Content scripts 披露（并与 EDGEADDONS.md 对齐）；能力未上线前不得提前改披露叙事。 -->

## Store Listing

**Extension Name** [REQUIRED]

Yiveno

<!-- Matches manifest `name` → `__MSG_app_name__` → _locales/en `app_name`. Max 75 characters. -->

**Short Description** [REQUIRED]

Highlight lines you want to keep, and find them again even when you forget what they were called.

<!-- 97 characters. Matches _locales/en `app_description`. Max 132. -->

**Detailed Description** [REQUIRED]

Yiveno helps you find what you already saved on the web — highlights, snippets, and bookmarks you captured with a light touch.

Capture while you browse: select text and save it in one step, or pull in bookmarks when you want them in your vault. Add a short note if it helps future-you remember why it mattered.

When you only remember a fragment — a phrase, a site name, a rough topic — open Find in the side panel and describe what you're looking for in your own words. Yiveno surfaces a short neighborhood of closest matches from your vault. You pick the right one; nothing claims to be the only answer.

You can also type `yi` in the address bar for a quick jump when you remember a keyword, open your full Vault to browse what you saved, and adjust settings when you want cloud sync or account features.

Your saves stay on your device by default. Cloud sync and sign-in are optional and off until you turn them on. Yiveno does not upload pages you never chose to save. Optional browsing-history import (user-triggered from Settings) stays on-device for local preference stats and can be cleared anytime.

Questions or feedback: support@yiveno.com · Privacy: https://yiveno.com/privacy

**Category** [REQUIRED]

Productivity

**Single Purpose** [REQUIRED]

<!-- 维护：改注入职责（阅读时回响 / 胶囊）→ 同批改本段 + Content scripts；见文件头 ADR-030 注记。 -->

Help users capture web excerpts and bookmarks, then find them later with natural-language clues from their own vault.

**Primary Language** [REQUIRED]

English

**Additional locales (extension package):** `_locales/en` + `_locales/zh_CN`. UI defaults follow the browser language; users can override in Settings → Language. Store listing primary language remains English.

**Additional locales (extension package):** `en`, `zh_CN` (`public/_locales/`). UI defaults follow the browser language; users can override in Settings → Language. Store listing copy remains English-primary.

## Graphics & Assets

| Asset                          | Dimensions          | Status                        | Filename                                                                                      |
| ------------------------------ | ------------------- | ----------------------------- | --------------------------------------------------------------------------------------------- |
| Store Icon [REQUIRED]          | 128×128 PNG         | ✅ Verified                   | `extension/public/images/icon128.png` (128×128 PNG, manifest `icons` + `action.default_icon`) |
| Screenshot 1 [REQUIRED]        | 1280×800 or 640×400 | ✅ Product UI (empty profile) | `docs/design/brand-assets/chrome-web-store/screenshot-01-sidepanel-recall-1280x800.png`       |
| Screenshot 2 [RECOMMENDED]     | 1280×800 or 640×400 | ✅ Product UI (empty vault)   | `docs/design/brand-assets/chrome-web-store/screenshot-02-vault-1280x800.png`                  |
| Screenshot 3 [RECOMMENDED]     | 1280×800 or 640×400 | ✅ Product UI (Settings)      | `docs/design/brand-assets/chrome-web-store/screenshot-03-settings-1280x800.png`               |
| Screenshot 4                   | 1280×800 or 640×400 | ⬜ Capture toolbar pending    | Capture — see Screenshot Notes #2                                                             |
| Screenshot 5                   | 1280×800 or 640×400 | ⬜ Optional                   | Omnibox / Getting Started — optional                                                          |
| Small Promo Tile [RECOMMENDED] | 440×280             | ✅ Verified                   | `docs/design/brand-assets/chrome-web-store/chrome-web-store-small-promo-440x280.png`          |
| Marquee Promo Tile             | 1400×560            | ✅ Verified                   | `docs/design/brand-assets/chrome-web-store/chrome-web-store-marquee-1400x560.png`             |

**母本目录：** `docs/design/brand-assets/chrome-web-store/`（不进扩展包；契约见 `extension-cws-graphics-contract.ts`）。  
**2026-10-31：** Screenshot 1–3 已换为 Playwright 加载 `dist` 的产品 UI（冷启动空库 Profile）。公开发布前建议用**日常真实库**重截：邻域非空的 Side Panel、有条目的 Vault、Capture 划存浮层。旧品牌 hero 见同目录 `archive-screenshot-01/02-*`。再生脚本：`docs/design/brand-assets/_captures/shot-extension-store.mjs`。

### Screenshot Notes

1. **Find (Side Panel)** — User enters a vague clue; neighborhood of saved items with titles, snippets, and open actions. Show Alt+Shift+Y entry if helpful.
2. **Capture** — Selection on a page with “Save to Yiveno” (toolbar or context menu); optional note field.
3. **Vault** — Browsable list/tree of saved items with favicons and saved dates.
4. **Omnibox quick jump** — Address bar `yi` keyword with a matching suggestion (optional).
5. **Settings** — Privacy/sync toggles; emphasize on-device storage / minimal upload and opt-in cloud (optional).

## Permissions Justification

<!-- 审核会逐项核对。改 manifest 须同批更新本表。 -->

| Permission                             | Type                                                                | Justification                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| -------------------------------------- | ------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `storage`                              | permissions                                                         | Saves extension settings, onboarding state, optional auth session handles, sync preferences, and local Find telemetry on the user’s profile. Required for the extension to remember choices between sessions.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `unlimitedStorage`                     | permissions                                                         | Allows the on-device vault (IndexedDB) to grow beyond Chrome’s default ~10 MB quota so larger personal libraries (excerpts + bookmarks) can stay local without silent eviction. No additional data is collected or transmitted because of this permission.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `alarms`                               | permissions                                                         | Schedules optional background cloud memory sync when the user enables sync. No alarm runs when sync is off.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `activeTab`                            | permissions                                                         | When the user saves from the current page (keyboard shortcut or toolbar), reads the active tab’s URL and title only for that user-initiated Capture. No background tab scanning.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `bookmarks`                            | permissions                                                         | Optional follow of the user’s Chrome bookmarks into the Yiveno vault when they explicitly turn on following Chrome bookmarks in Settings (or onboarding). Turning follow on brings existing bookmarks on this device into the local vault and keeps following later changes; turning follow off keeps already imported items and stops following. Not used to browse bookmarks silently.                                                                                                                                                                                                                                                                                                                                                               |
| `contextMenus`                         | permissions                                                         | Adds “Save to Yiveno” on selected text so users can Capture a highlight without opening the side panel first.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `scripting`                            | permissions                                                         | Used for on-demand page functions after a user action: re-inject or call the Capture toolbar API when a save/region shortcut needs it, read the current text selection (plus a short surrounding context) for Capture, show short in-page voice-find feedback, and—only if the user enables optional content extract in Settings—read visible-tab body text when they open a page they already saved. Separate from the always-declared content script below.                                                                                                                                                                                                                                                                                          |
| `tabs`                                 | permissions                                                         | Opens Vault and Settings pages, focuses existing Yiveno tabs, and navigates to a saved item’s source URL when the user chooses Open from a Find result.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `sidePanel`                            | permissions                                                         | Hosts the main Find experience where users submit clues and review matched items from their vault.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `favicon`                              | permissions                                                         | Shows recognizable site icons next to saved items in the Vault using Chrome’s built-in favicon service (`/_favicon/`), so users can scan results faster.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `offscreen`                            | permissions                                                         | Creates a hidden extension document so the optional voice find-and-open shortcut can run the browser’s speech recognition without opening the side panel. No continuous recording; used only when the user presses the bound shortcut.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `notifications`                        | permissions                                                         | Shows a short system notification after a successful voice find-and-open (what was heard and which page opened), or when speech was unclear. Clicking the notification focuses the opened tab.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `history`                              | optional_permissions                                                | Requested only when the user turns on **Use my browsing habits** in Settings. Reads URLs, visit counts, and timestamps for the last 90 days (with a daily on-device refresh while the switch stays on) to build preference stats. Data stays local; the user can turn it off or clear it anytime. Not used for continuous monitoring or upload.                                                                                                                                                                                                                                                                                                                                                                                                        |
| `https://api.yiveno.com/*`             | host_permissions                                                    | Calls Yiveno’s API (Cloudflare Worker) for optional features the user invokes: clue understanding, embeddings, sync API, auth/device session, quota checks, optional content-extract summaries (Settings, default off), and MCP beta endpoints. Extension does **not** call `*.supabase.co` directly (website auth uses Supabase; extension traffic stays on `api.yiveno.com`). No full-vault upload by default.                                                                                                                                                                                                                                                                                                                                       |
| `https://*.r2.cloudflarestorage.com/*` | host_permissions (Pro media sync · ships with media upload feature) | When a signed-in **Pro** user enables cloud sync and uploads excerpt **image bytes**, the extension uploads and downloads objects **directly** to Yiveno’s Cloudflare R2 buckets using **short-lived presigned URLs** issued by `api.yiveno.com`. The Worker signs and validates; it does **not** proxy image bodies. Only user-initiated media sync (not full-vault bulk). Free / sync-off users do not use this host. Same disclosure applies on Edge Add-ons (ADR-020). **Manifest:** this host pattern will be added in the same release as the media-sync feature (infrastructure batch E0 prepares buckets and disclosure ahead of E1/F).                                                                                                        |
| `http://localhost:8787/*`              | host_permissions                                                    | **Development only:** local Cloudflare Worker API during unpacked/dev builds. Remove or exclude from the store submission package if reviewers require production-only host permissions.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `http://*/*`                           | host_permissions                                                    | (1) Optional weekly link check of URLs the user already saved (bookmarks / excerpt sources), ranked locally for Find—URLs not sent to Yiveno servers; toggle in Settings → AI. (2) Allows Capture-related `scripting` on open http pages when a user gesture/`activeTab` alone is not enough (e.g. save shortcut re-inject). (3) If the user enables content extract: read the already-open saved page’s visible text for on-device→API summary (default off). **Note:** http image URLs inside saved Markdown excerpts are **not** auto-fetched into the on-device media cache.                                                                                                                                                                       |
| `https://*/*`                          | host_permissions                                                    | Same as `http://*/*` for https saved URLs / open tabs: optional weekly link check, Capture scripting fallback, and optional content extract when the user opens a saved page with that Settings switch on. **Also** used when the user saves a manual excerpt that contains Markdown images, or later taps Vault’s one-tap repair for older excerpts: the extension may fetch those **https** image URLs **without cookies** (`credentials: omit`) to store a local, EXIF-stripped copy in IndexedDB so the excerpt can still show images if the remote CDN later expires or requires login. Opening Vault or starting the extension never silently fetches images; repair runs only after an explicit user tap. http image URLs are not auto-fetched. |

### Content scripts (manifest, not a permission row)

<!-- 维护：改注入职责（阅读时回响 / 胶囊）→ 同批改本表 + Single Purpose；见文件头 ADR-030 注记。现行 = 划词后才出保存条；保存时回响仅在保存成功浮层内；阅读时回响 / 胶囊未上线。 -->

| Declaration                                                   | Justification                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| ------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `content-selection-toolbar.js` on `http://*/*`, `https://*/*` | Declared at `document_idle` on http(s) pages so Capture UI can appear without a separate install step. The save toolbar UI renders only after the user selects text (or uses a save / region-capture shortcut). May also show a short voice-find feedback banner when the user runs that shortcut. After a successful save, a related prior save may briefly appear inside the save-success overlay (same Capture UI)—not while merely reading. Reads selected text (and short surrounding context) or text inside a user-drawn region when Capture runs; does not continuously scan or upload page bodies in the background. |

### Other manifest capabilities

| Capability                                                              | Justification                                                                                                                                                                                                                                                                                                                                                                                                               |
| ----------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `omnibox` keyword `yi`                                                  | Lets users type a remembered keyword in the address bar for quick jump suggestions from their saved vault, without opening the side panel.                                                                                                                                                                                                                                                                                  |
| `externally_connectable` (yiveno.com, yiveno.cn, localhost website dev) | Allows the Yiveno website sign-in flow to hand auth back to the extension after the user completes website sign-in (email OTP / magic link, or Google / Microsoft OAuth) in a browser tab. Production matches: `yiveno.com` / `www` / `yiveno.cn` / `www`. Dev builds also allow `localhost:3001` / `localhost:3002`. Same package also targets Microsoft Edge Add-ons (see `EDGEADDONS.md` · ADR-020).                     |
| `options_ui` → Settings                                                 | Full-page settings for privacy, sync, imports, and account data controls.                                                                                                                                                                                                                                                                                                                                                   |
| `commands` → `voice_recall_open` (default `Alt+Shift+V`)                | Optional voice find-and-open shortcut (default `Alt+Shift+V`; remappable in `chrome://extensions/shortcuts`). Dictates with the browser speech service (often vendor cloud STT — Yiveno does not upload raw audio to `api.yiveno.com`), runs Find, and opens only a high-confidence `top_pick` in a new tab (low confidence / no match → notification handoff; click opens the side panel). Toggle in Settings → Shortcuts. |

## Privacy & Data Use

### Data Collection

**Does the extension collect user data?** Yes

| Data Type                    | Collected?             | Transmitted Off-Device?                                          | Purpose                                                                                                                                                                                                                                                                                  | Shared with Third Parties?                                                                  |
| ---------------------------- | ---------------------- | ---------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| Personally identifiable info | Yes (if sign-in)       | Yes, when signed in                                              | Account id, email, display name/avatar from sign-in (email OTP or OAuth provider)                                                                                                                                                                                                        | No (processed via auth provider + our API)                                                  |
| Health info                  | No                     | No                                                               | —                                                                                                                                                                                                                                                                                        | No                                                                                          |
| Financial info               | No                     | No                                                               | —                                                                                                                                                                                                                                                                                        | No                                                                                          |
| Authentication info          | Yes (if sign-in)       | Yes, when signed in                                              | Session tokens for account and optional cloud sync; `setUninstallURL` always opens the uninstall feedback page; when signed in, a one-time revoke token is attached so removing the extension can clear the remote extension session (website login and memories unchanged)              | No                                                                                          |
| Personal communications      | No                     | No                                                               | —                                                                                                                                                                                                                                                                                        | No                                                                                          |
| Location                     | No                     | No                                                               | —                                                                                                                                                                                                                                                                                        | No                                                                                          |
| Web history                  | Optional (user switch) | No (local only)                                                  | Only if the user turns on browsing habits in Settings: URLs / visit counts / timestamps for local preference stats, refreshed daily while on. Never uploaded. Can be turned off or cleared. Not continuous monitoring beyond that opt-in refresh.                                        | No                                                                                          |
| User activity                | Yes                    | Local by default; cloud only if sync on                          | Find interactions (e.g. opens, dismissals) to improve ordering on the user’s vault                                                                                                                                                                                                       | No                                                                                          |
| Website content              | Yes (user-initiated)   | Local by default; cloud only if sync on (extract API if enabled) | Text excerpts, page title/URL, and notes the user explicitly Captures. Optional content extract (Settings, default off): when the user opens a page they already saved, visible-tab body text may be sent to Yiveno’s API for a short summary stored as a vault excerpt.                 | No (stored in user’s vault; cloud bucket if sync enabled; extract via our API when enabled) |
| Microphone / voice dictation | Yes (user-initiated)   | Possibly (browser speech service)                                | Optional: user taps the mic in the Find composer to dictate a clue. Audio is handled by the browser’s Web Speech / speech-recognition stack (often a vendor cloud STT). Yiveno does not upload the raw audio to `api.yiveno.com`. Resulting text stays in the composer like typed clues. | Browser vendor speech stack only (not Yiveno servers)                                       |

### Data Use Certification

- [x] Data is NOT sold to third parties
- [x] Data is NOT used for purposes unrelated to the extension's core functionality
- [x] Data is NOT used for creditworthiness or lending purposes

### AI / clue understanding (disclosure note)

When the user submits a Find clue, limited text may be sent to Yiveno’s API (`api.yiveno.com`) for natural-language understanding. The model is not the system of record for vault CRUD; memories remain in IndexedDB (and optional cloud sync). See privacy policy §2.4.

### Voice dictation (disclosure note)

Optional microphone use is **user-initiated** (composer mic control, or the voice find-and-open shortcut). It is **dictation into clue text only** — not a real-time voice chat. Audio is handled by the browser’s Web Speech / speech-recognition stack (often a vendor cloud STT); Yiveno does **not** claim “audio stays on this device,” and does not upload raw audio to `api.yiveno.com`. When the side panel cannot show the system mic prompt, Yiveno shows an in-panel Allow strip (tries `getUserMedia` there; if that still fails, opens the browser’s site settings for this extension). See privacy policy §2.4a.

## Privacy Policy

**Privacy Policy URL** [REQUIRED]

https://yiveno.com/privacy

## Distribution

**Visibility**: **Not submitted** (as of 2026-10-18). No Chrome Web Store public or unlisted listing yet; no real install base from the Store. Planned path when ready: Unlisted (initial beta) → Public.

**Regions**: All regions (unless product/legal restricts later)

**Commercial status (developer note)**: Not charging the public yet. Free/Pro and Dodo checkout may be wired in code; live paid customers = none until explicitly launched.

## Developer Info

**Publisher Name** [REQUIRED]

Yiveno

**Legal operator (developer note · not a CWS form field)**

Individual operator based in Hangzhou, China (not yet a registered company). May later operate via a Hangzhou-registered company. Privacy: https://yiveno.com/privacy

**Contact Email** [REQUIRED]

privacy@yiveno.com

**Support URL / Email** [RECOMMENDED]

mailto:support@yiveno.com · https://yiveno.com/faq#contact

**Homepage URL** [RECOMMENDED]

https://yiveno.com

## Version History

| Version | Date       | Changes                                                                        | Status |
| ------- | ---------- | ------------------------------------------------------------------------------ | ------ |
| 4.0.0   | 2026-08-30 | Side Panel Find shell, Vault, Capture, optional cloud sync, omnibox quick jump | Draft  |

## Review Notes

### Known Issues / Limitations

- **Local-first:** Memories stay in IndexedDB until the user enables cloud sync.
- **Not a bookmark manager primary pitch:** Bookmark sync is optional; core value is Capture + Find from personal traces.
- **Find delivers a neighborhood, not a single oracle answer:** Store copy must not promise “always picks the right one.”
- **`localhost:8787` host permission:** Present in dev `public/manifest.json` only. **`bun run --cwd extension build:prod`** / `cd extension && bun run pack:store`（`NODE_ENV=production`）strips it from repo-root `dist-prod/manifest.json` via `clean-dist` before store upload. ZIP 落在 `extension/yiveno-extension-store.zip`（CWS 与 Edge 同包 · ADR-020）。
- **Dual store:** Same ZIP for Chrome Web Store and Microsoft Edge Add-ons; listing metadata split across this file and `EDGEADDONS.md`.
- **Store screenshots / promo tiles:** Screenshot 1–3 + promo tiles ready (see Graphics table). Capture toolbar still pending; prefer re-shoot Side Panel/Vault on a daily vault before public listing.
- **MCP beta:** Read-only MCP exists; not marketed as a primary user feature in the listing.

<!-- 维护（非审核文案）：ADR-030 触发条件见文件头注记；胶囊 / 阅读时回响上线前须同批改 Single Purpose + Content scripts（与 EDGEADDONS.md 对齐）。 -->

### Rejection History

| Date | Reason | Fix Applied | Resubmitted |
| ---- | ------ | ----------- | ----------- |
| —    | —      | —           | —           |
