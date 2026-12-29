# Microsoft Edge Add-ons Listing — Yiveno

> Last Updated: 2026-12-29

<!-- 开发者向：Edge 上架草稿本，与 extension/public/manifest.json + CHROMEWEBSTORE.md 同步维护。商店用户向文案仅美式英语。双店同包见 ADR-020。 -->
<!-- 维护注记（非审核文案 · ADR-030）：页面注入脚本若从「仅划词 / 用户发起的 Capture 浮层」扩展为「旧痕迹轻提示胶囊 / 阅读时回响」在未保存浏览中主动浮现，必须同批修订本文件 Single Purpose 与 Content scripts 披露（并与 CHROMEWEBSTORE.md 对齐）；能力未上线前不得提前改披露叙事。 -->

## Store Listing

**Extension Name** [REQUIRED]

Yiveno

**Short Description** [REQUIRED]

Highlight lines you want to keep, find them even when you forget the name, and jump back to the source.

**Detailed Description** [REQUIRED]

Yiveno helps you find what you already saved on the web — highlights, notes, and bookmarks you saved with a light touch.

Save while you browse: select text and save it in one step, or pull in bookmarks when you want them in your Vault. Add a short note if it helps future-you remember why it mattered.

When you only remember a fragment — a phrase, a site name, a rough topic — open Find in the side panel and describe what you're looking for in your own words. Yiveno surfaces closest matches from your Vault with the original quote and a direct link back to the source so you can verify. You pick the right one; nothing claims to be the only answer.

Free keeps the full loop on this device. Pro adds cloud sync, backups, and more room for your Vault — not smarter Find.

AI is on by default: saving sends highlight text and notes to DeepInfra (US) for enrichment and clue understanding and to Cloudflare Workers AI for embeddings — no training, default zero retention. Turn AI off anytime and no cloud AI calls are made. Your bookmarks list stays on this device; while AI is on, bookmark titles and links are sent to help index them.

You can also type `yi` in the address bar for a quick jump when you remember a keyword, open your full Vault to browse what you saved, and adjust settings for cloud sync or account features.

Works in Microsoft Edge (Chromium).

Questions or feedback: support@yiveno.com · Privacy: https://yiveno.com/privacy

**Category** [REQUIRED]

Productivity / Tools

**Single Purpose** [REQUIRED · same product purpose as CWS; Edge form may not label this field identically]

<!-- 维护：改注入职责（阅读时回响 / 胶囊）→ 同批改本段 + Content scripts；见文件头 ADR-030 注记。口径与 CHROMEWEBSTORE.md 保持一致。 -->

Help users save web highlights, notes, and bookmarks in a personal Vault, and find them later by describing what they remember with direct links back to the source.

**Primary Language** [REQUIRED]

English

**Additional locales (extension package):** English is primary. Package includes `_locales/en` + `_locales/zh_CN`. zh_CN serves overseas Chinese users in the United States and Canada. UI defaults follow the browser language; users can override in Settings → Language. Store listing remains English-primary.

## Graphics & Assets

Edge Add-ons requires at least a **logo** and **small promotional tile**. Reuse CWS-ready assets unless Edge-specific crop is needed.

| Asset                  | Dimensions          | Status                                     | Source                                                                                                       |
| ---------------------- | ------------------- | ------------------------------------------ | ------------------------------------------------------------------------------------------------------------ |
| Store Icon / Logo      | 128×128 PNG         | Ready                                      | `extension/public/images/icon128.png`                                                                        |
| Small Promo Tile       | 440×280             | Ready                                      | `docs/design/brand-assets/chrome-web-store/chrome-web-store-small-promo-440x280.png`                         |
| Screenshot 1           | 1280×800 or 640×400 | Ready (empty profile · 提交前建议换真实库) | `docs/design/brand-assets/chrome-web-store/screenshot-01-sidepanel-recall-1280x800.png`                      |
| Screenshot 2           | 1280×800 or 640×400 | Ready (empty vault · 提交前建议换真实库)   | `docs/design/brand-assets/chrome-web-store/screenshot-02-vault-1280x800.png`                                 |
| Screenshot 3           | 1280×800 or 640×400 | Ready (Settings)                           | `docs/design/brand-assets/chrome-web-store/screenshot-03-settings-1280x800.png`                              |
| Product UI screenshots | same                | Align with CWS · 4/5 待补 before submit    | Find Side Panel / Vault / Settings / save toolbar / AI disclosure — see `CHROMEWEBSTORE.md` Screenshot Notes |

**双店共用：** 母本目录 `docs/design/brand-assets/chrome-web-store/`（不进扩展包）；Edge 提交可直接上传同批图，无需第二套品牌方向。空库截图提交前应替换（本批不产图）。

## Permissions Justification

与 [`CHROMEWEBSTORE.md`](./CHROMEWEBSTORE.md) **同一表**（同包；含 `scripting` / `host_permissions` / Privacy Website content / `commands` 全 7 项等现行措辞）。Edge 侧补充：

- **bookmarks：** optional follow of the user’s **browser bookmarks** when they explicitly turn on following in Settings — not silent scanning. Bookmarks list stays on this device; while AI is on, bookmark titles and links are sent to help index them.
- **Pro 图片云同步（R2）：** `https://*.r2.cloudflarestorage.com/*` 已在 manifest 声明并保留于生产商店包 — 预签名直传/直下 highlight 图片字节（Worker 只签发，不代理体）；详见 `CHROMEWEBSTORE.md` host_permissions 该行。
- **`externally_connectable` 生产域：** 仅 `yiveno.com`、`www.yiveno.com`。Dev 另含 `localhost:3001` / `localhost:3002`；`clean-dist` 为商店包剔除 localhost 与 `yiveno.cn`。
- **`alarms` / `api.yiveno.com` / AI default：** 与 CWS 同表 — AI 默认开；关闭后无云端 AI 调用。

### Content scripts (manifest, not a permission row)

<!-- 维护：改注入职责（阅读时回响 / 胶囊）→ 同批改本表 + Single Purpose；见文件头 ADR-030 注记。现行 = 划词后才出保存条；保存时回响仅在保存成功浮层内；阅读时回响 / 胶囊未上线。口径与 CHROMEWEBSTORE.md 一致。 -->

| Declaration                                                   | Justification                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| ------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `content-selection-toolbar.js` on `http://*/*`, `https://*/*` | Declared at `document_idle` on http(s) pages so the save toolbar UI can appear without a separate install step. The save toolbar UI renders only after the user selects text (or uses a save / region-save shortcut). May also show a short voice-find feedback banner when the user runs that shortcut. After a successful save, a related prior save may briefly appear inside the save-success overlay (same save toolbar UI)—not while merely reading. Reads selected text (and short surrounding context) or text inside a user-drawn region when a save runs; does not continuously scan or upload page bodies in the background. |

## Privacy Policy

**Privacy Policy URL** [REQUIRED]

https://yiveno.com/privacy

Privacy & Data Use disclosure (Website content / AI / voice) matches [`CHROMEWEBSTORE.md`](./CHROMEWEBSTORE.md) — same package, same honesty (AI on by default; DeepInfra US + Cloudflare Workers AI; turn AI off → no cloud AI calls).

## Distribution

**Visibility**: Private (trusted testers). **Not submitted** (as of 2026-10-30). No public Edge Add-ons listing yet.

**Regions**: United States and Canada (excluding Quebec; Mainland China excluded). Same regional scope as CWS.

**Partner Center 账号（运维 · 非商店表单字段）：**

| 项                       | 值                                                                                                                                                                                                                                                   |
| ------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **MSA 登录邮箱**         | `admin@yiveno.com`                                                                                                                                                                                                                                   |
| **账号状态**             | **Microsoft Edge 程序已报名**（2026-10-30）：Publisher=`Yiveno` · Individual · China · MSA=`admin@yiveno.com`；仪表盘已可见 `Create new extension`；**账号核验未完成**（需按邮件/Account Settings 完成 verification 后方可上架）；尚未首次提交扩展包 |
| **Primary Owner 硬约束** | 必须是 **个人 MSA**。自定义域邮箱可以，但须按个人账号注册（account.microsoft.com）。**仅** Azure AD / 工作或学校账号 **不能** 作 Primary Owner——若登录后提示无法作为个人开发者，需改用/关联合格 MSA。                                                |

**Partner Center（首次提交步骤）：**

> **说明：** 官网/Partner Center **没有**单独叫「Microsoft Edge 开发者计划」的产品页可搜。正确叫法是在 Partner Center 里 **enroll into the Microsoft Edge program**（卡片上常写 **Microsoft Edge** / **Get started**）。权威步骤：[Register as a Microsoft Edge extension developer](https://learn.microsoft.com/en-us/microsoft-edge/extensions/publish/create-dev-account)。

1. **报名（二选一）**
   - **直达（优先）：** 用 MSA 打开  
     [partner.microsoft.com/.../enrollnow/msedgeaddons](https://partner.microsoft.com/en-us/dashboard/account/exp/enrollnow/msedgeaddons)  
     （Edge 扩展团队在官方 issue 里给出的报名链；登录后应出现 **Microsoft Edge Developer Account Registration** 表单）
   - **菜单路径：** [Partner Center](https://partner.microsoft.com/) → 右上角 **齿轮 Settings** → **Account settings** → **Programs** → 找到 **Microsoft Edge** 卡片 → **Get started**
2. 表单里选 **Account country/region**（选完不可改）→ **Individual**（Yiveno 尚未注册公司；Company 要法人核验、更慢）→ Publisher display name 填 `Yiveno` → 勾协议 → **Finish**。无扩展上架费。
3. `cd extension && bun run pack:store` → 从**仓库根** `dist-prod/` 打 ZIP，产出 `extension/yiveno-extension-store.zip`（勿指向不存在的 `extension/dist`）。
4. 填本文件 Store Listing 字段 + 隐私 URL + logo / small promo tile（见 Graphics）。
5. 审核通过后，把商店公开 URL 写入 [`website/src/install/store-links.ts`](website/src/install/store-links.ts) 的 `EDGE_ADDONS_LISTING_URL`（官网 Install CTA 自动从 Coming soon 变为可点深链）。

**若看不到 Microsoft Edge / Get started：**

| 现象                                              | 常见原因                                              | 处理                                                                                                |
| ------------------------------------------------- | ----------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| 只有 Windows / Office / Azure 等程序卡，没有 Edge | 当前登录是 **工作/学校账号**，或尚未进 Edge 报名流    | 先试上面 **直达链接**；仍无 → 换个人 MSA（Outlook/Live/Hotmail，或 GitHub 登录由系统创建 MSA）再试  |
| 登录后进了 CSP / 企业 Partner 工作区              | 账号绑了企业 Partner 身份，Edge 扩展报名入口被盖住    | 无痕窗口 + 仅 MSA 登录；或直达 `enrollnow/msedgeaddons`                                             |
| `admin@yiveno.com` 被当成 Entra 工作账号          | 自定义域常落成工作账号，**不能**作 Edge Primary Owner | 新建个人 MSA（如 `…@outlook.com`）作 Primary Owner；`admin@yiveno.com` 可作联系邮箱，不必当登录主号 |

**Partner Center:** Enroll in the **Microsoft Edge** program with a **Microsoft account (MSA)** as Primary Owner (work/school account alone is not supported). No registration fee for Edge extensions.

**Commercial status:** Same as CWS — not charging the public until explicitly launched.

**Install CTA (product):** After listing, point Install CTA at this store deep link for Edge-reachable users (US/CA scope). CWS-reachable users may still use Chrome (ADR-020).

## Developer Info

**Publisher Name:** Yiveno

**Partner Center MSA (ops):** admin@yiveno.com — Primary Owner 登录；商店对外联系仍用下方 Contact / Support。

**Contact Email:** privacy@yiveno.com

**Support:** mailto:support@yiveno.com · https://yiveno.com/faq#contact

**Homepage:** https://yiveno.com

## Version History

| Version | Date       | Changes                         | Status |
| ------- | ---------- | ------------------------------- | ------ |
| 4.0.0   | 2026-10-28 | Same package as CWS draft 4.0.0 | Draft  |

## Review Notes

- Same MV3 ZIP as Chrome Web Store submission (`bun run --cwd extension build:prod` strips localhost Worker host; `externally_connectable` production keeps `yiveno.com` / `www.yiveno.com` only).
- Do not claim “Chrome-only” in Edge listing copy.
- **`minimum_chrome_version: "148"`:** Same as CWS — product targets Chromium 148+.
- AI on by default (DeepInfra US + Cloudflare Workers AI); turn AI off → no cloud AI calls. Find surfaces closest matches with verifiable quotes and source links — not an oracle single answer.
- Manual ZIP sideload is not the primary distribution path (ADR-020); store listing is Private trusted testers for US/CA.

<!-- 维护（非审核文案）：ADR-030 触发条件见文件头注记；胶囊 / 阅读时回响上线前须同批改 Single Purpose + Content scripts（与 CHROMEWEBSTORE.md 对齐）。 -->

### Rejection History

| Date | Reason | Fix Applied | Resubmitted |
| ---- | ------ | ----------- | ----------- |
| —    | —      | —           | —           |

## Edge 真机验收（提交前）

清单权威：`yiveno-docs/specs/engineering/Edge-真机验收清单.md`。加载路径 = 仓库根 `dist/`（维护者常驻 watch；勿叠第二份 build）。覆盖：Side Panel、保存划词、书签灌库、Find、Omnibox `yi`、官网桥（`yiveno.com` / `www.yiveno.com`）、`edge://extensions/shortcuts`、卸载页。
