---
name: Yiveno
description: Quiet personal memory — find what you saved.
colors:
  ink: '#192420'
  ink-mid: '#1e2c26'
  paper: '#f0f3ee'
  paper-dim: '#e8ece5'
  charcoal: '#222c24'
  muted: '#586860'
  border: '#ced8cb'
  sage: '#4b6054'
  sage-dark: '#3a4e44'
  sage-muted: '#82998c'
  sage-faint: '#c6d6ca'
  sage-on: '#d8ede2'
  hero-fg: '#dce8de'
  hero-muted: 'color-mix(in srgb, sage-on 55%, transparent)'
  danger: '#a05a3c'
roles:
  surface: '{colors.paper}'
  surface-2: '{colors.paper-dim}'
  surface-ink: '{colors.ink}'
  surface-raised: 'color-mix(paper 72%, white)'
  surface-white: '#ffffff'
  surface-chrome: 'color-mix(paper, paper-dim)'
  surface-accent-soft: 'color-mix(accent 14%, paper)'
  on-surface: '{colors.charcoal}'
  on-surface-muted: '{colors.muted}'
  on-ink: '{colors.hero-fg}'
  on-ink-muted: '{colors.hero-muted}'
  accent: '{colors.sage}'
  accent-hover: '{colors.sage-dark}'
  on-accent: '{colors.sage-on}'
  border: '{colors.border}'
  border-strong: 'color-mix(border 62%, charcoal)'
  border-control: '#7d8c82'
  overlay-scrim: 'rgb(0 0 0 / 45%)'
  danger: '{colors.danger}'
  focus-ring: 'color-mix(accent 68%, transparent)'
  danger-ring: 'color-mix(danger 75%, transparent)'
  # disabled-opacity / disabled-saturate = 校准常量；控件禁用走 disabled-filter（批 V5.1）
  disabled-opacity: '0.55'
  disabled-saturate: '0.65'
  disabled-filter: 'opacity(0.55) saturate(0.65)'
typography:
  display:
    fontFamily: 'Fraunces, Georgia, Times New Roman, serif'
    fontWeight: 400
    letterSpacing: '-0.03em'
    lineHeight: 1.1
  body:
    fontFamily: 'Work Sans, system-ui, sans-serif'
    fontWeight: 400
    lineHeight: 1.5
  body-light:
    fontFamily: 'Work Sans, system-ui, sans-serif'
    fontWeight: 300
    lineHeight: 1.7
  # Extension dense UI scale（设计标准 §4.5）；与上方营销 display/body 族并列，不覆盖
  text-display: '28px'
  text-title: '20px'
  text-body: '14px'
  text-meta: '13px'
  text-caption: '12px'
  font-weight-regular: 400
  font-weight-medium: 500
  font-weight-semibold: 600
  leading-tight: 1.3
  leading-snug: 1.4
  leading-relaxed: 1.5
spacing:
  2xs: '4px'
  xs: '8px'
  sm: '12px'
  md: '16px'
  indent: '20px' # list/settings indent · Queue 2B-1b
  lg: '24px'
  xl: '32px'
  section: '40px' # block rhythm / clamp mid · Queue 2B-1b
  2xl: '48px'
  section-lg: '56px'
  3xl: '64px'
  hero-sm: '72px' # marketing / page-shell · Queue 2B-1b
  hero: '80px'
  hero-md: '88px'
  hero-lg: '96px'
  hero-xl: '112px'
  section-y: 'clamp(88px, 11vw, 128px)'
  page-x: 'clamp(28px, 6.5vw, 104px)'
# fluid type clamp bounds (--text-fluid-*): 15–88px · Queue 2B-1b · see brand.css
rounded:
  xs: '4px'
  sm: '8px'
  md: '10px'
  lg: '12px'
  xl: '16px'
  full: '9999px'
components:
  button-primary:
    backgroundColor: '{roles.accent}'
    textColor: '{roles.on-accent}'
    rounded: '{rounded.md}'
    padding: '0 26px'
    height: '50px'
  button-primary-hover:
    backgroundColor: '{roles.accent-hover}'
    textColor: '{roles.on-accent}'
  button-secondary:
    backgroundColor: 'transparent'
    textColor: '{roles.accent}'
    rounded: '{rounded.md}'
    height: '44px'
  surface-ink:
    backgroundColor: '{roles.surface-ink}'
    textColor: '{roles.on-ink}'
  surface-paper:
    backgroundColor: '{roles.surface}'
    textColor: '{roles.on-surface}'
---

# Yiveno Design System

> **Normative companion (中文完整标准):** [`docs/design/Yiveno-设计标准-v1.md`](docs/design/Yiveno-设计标准-v1.md) **v1.57**  
> **Product truth:** [`docs/product/Yiveno-产品文档-v4.0.md`](docs/product/Yiveno-产品文档-v4.0.md) §0  
> **Terminology (Glossary):** [`docs/product/Yiveno-术语表.md`](docs/product/Yiveno-术语表.md) — user Recall input = **clue**; `clues.note` = **note** (附注)
> **Brand assets:** [`docs/design/brand-assets/README.md`](docs/design/brand-assets/README.md)  
> **Authority:** [`packages/design-tokens/css/brand.css`](packages/design-tokens/css/brand.css) — colors, roles, `--space-*`, `--radius-*`, `--text-*` / `--text-reading-*` / `--font-weight-*` / `--leading-*` (§4.5). Extension UI: self-built `App*` components (`AppButton`, `AppModal`, `AppInput`, `AppCheckbox`, …; `AppSelect` deferred) + [`extension-ui.css`](extension/src/styles/extension-ui.css). Extension dark overlay: [`packages/design-tokens/css/dark.css`](packages/design-tokens/css/dark.css) (`data-color-scheme`; Settings Appearance system/light/dark; **website does not import**).

## Overview

Yiveno feels like **quiet technology + editorial precision + personal memory**: calm, intelligent, trustworthy, human — never loud AI chrome.

Visual world locked from the marketing site:

- Deep **ink** green for brand moments
- Warm-cool **paper** for content
- Restrained **sage** for action
- **Fraunces** (display) × **Work Sans** (UI/body)

Positioning must never read as: AI tool, bookmark manager, knowledge base, Notion clone, ChatGPT shell, or purple SaaS.

## Colors (Brand Core)

| Token       | Hex / value | Role                                        |
| ----------- | ----------- | ------------------------------------------- |
| `ink`       | `#192420`   | Brand dark, hero, deep logo fields, OG dark |
| `paper`     | `#f0f3ee`   | Default light surface                       |
| `paper-dim` | `#e8ece5`   | Alternate light band, footer                |
| `sage`      | `#4b6054`   | Primary action / emphasis                   |
| `sage-dark` | `#3a4e44`   | Hover / pressed on sage                     |
| `sage-on`   | `#d8ede2`   | Text/icon on sage                           |
| `charcoal`  | `#222c24`   | Body text on paper                          |
| `muted`     | `#586860`   | Secondary text                              |
| `border`    | `#ced8cb`   | Hairlines                                   |
| `danger`    | `#a05a3c`   | Errors (quiet, not alarmist)                |

## Product Roles (v1 frozen)

Canonical CSS names in `site-critical.css`. Prefer roles over raw Brand Core in product/marketing UI.

| Role                    | Maps to / derives from                  |
| ----------------------- | --------------------------------------- |
| `--surface`             | paper                                   |
| `--surface-2`           | paper-dim                               |
| `--surface-ink`         | ink                                     |
| `--surface-raised`      | color-mix(paper 72%, white)             |
| `--surface-white`       | `#ffffff`                               |
| `--surface-chrome`      | color-mix(paper, paper-dim)             |
| `--surface-accent-soft` | color-mix(accent 14%, paper)            |
| `--on-surface`          | charcoal                                |
| `--on-surface-muted`    | muted                                   |
| `--on-ink` / muted      | hero-fg / hero-muted                    |
| `--accent` / hover / on | sage / sage-dark / sage-on              |
| `--pro-gradient`        | sage → ink-mid（Pro 头像环）            |
| `--pro-gradient-soft`   | sage/ink-mid × paper 浅渐变（Pro 签底） |
| `--pro-on-soft`         | ink（Pro 签字）                         |
| `--border` / strong     | border / color-mix(border, charcoal)    |
| `--danger` / rings      | danger + focus/danger rings             |
| `--shadow-ink-sm/md`    | ink-tinted elevation                    |

**Rules**

- Brand recognition = ink + paper + sage. Do not introduce a second primary hue.
- Forbidden as brand accents: bright purple, electric blue, neon, rainbow gradients, high-saturation coral/pink as “AI energy.”
- **Do not** regenerate third-party theme-builder palettes as the source of truth.
- Authority path: `packages/design-tokens/css/brand.css` (color + space + radius + type scale).
- Extension product CSS: Roles / `--space-*` / `--radius-*` / `--text-*` / `--font-weight-*` / `--leading-*`. Self-built `App*` components (`AppButton`, `AppModal`, `AppSectionTabs`, `AppSkeleton`, `AppAnimatedNumber`, `AppEmptyState`, `AppAccountIdentityChip`, …).
- **Skeleton:** `AppSkeleton` block primitive (size/radius + shimmer; reduced-motion static); compose **only** for Vault loading cards (flat 71px / bookmark-tree 32px) — see design standard §6.2.8 / §6.2.5; G-1 whitelist.
- **Animated number:** `AppAnimatedNumber` — integer count ease-out (~300ms), tabular-nums, reduced-motion instant; aria via caller final label — see §6.2.9.
- **Empty state:** `AppEmptyState` — centered icon well + title + optional description/action; required for empty/no-hit surfaces (Vault / Detail / Review / GS no-hit; import progress faces exempt); see §6.2.10.
- **Content refresh wait:** blur overlay + centered `loader_circle` (opacity ~120ms; ≥150ms before show) only for **explicit** ready-state long tasks (`listRefreshing`); **ready tab switch / filter / query reload** keep list visible — no skeleton, no blur overlay; first paint uses mirrored list skeleton; `AppLinearProgress` only for determinate long tasks (e.g. bookmark import); see §6.2.11 / §6.2.5.
- **Account identity capsule:** All navigable extension page headers (`AppPageHeader`, default on) merge avatar + tier into one full-radius capsule at the top-right (Side Panel / Vault / Settings / Detail / Review); Settings in-page pills retired (v1.29); **pending** = same-geometry slot (no Trial/Free/Pro guess); **unknown ≠ any tier copy**; confirmed Pro only: soft gradient capsule + avatar ring via `--pro-*` tokens; see §5.6.1 / §6.2.12 / product §2.5.1.
- **External-jump affordance (§6.2.13):** Leaving the extension for `chrome://` / `edge://`, Yiveno website info/billing pages, or third-party portals → trailing `open_in_new` after button copy (≈14px) or row-end `arrow_up_right` on full-row links. Exempt: opening saved MemoryItem URLs as the primary content action, in-extension navigation, mid-sentence prose links, markdown/body links, same-origin website nav, Sign-in/Connect primary CTAs, implicit opens without a dedicated control, and Retry whose jump cue lives on the primary CTA.
- **Control hint tiers (§7.1 · v1.73):** Under-label static copy = A visible consequence (one line, never tooltip-only) / B mechanism via shared `AppInfoTip` (info icon after label) / C delete redundant. Not for dynamic status, empties, modal consequences, or button tooltips themselves.
- **Async value slots:** Unknown async values use same-geometry placeholders — never a guessed default (tier, count, name). Settings account: local snapshot sets signed-in/out topology on first frame (SW corrects); skeleton lines use rem widths; ready empty values show `—` (not eternal skeleton); plan chip pending slot; plan hint 2-line + CTA 40px slot; quota pending mirrors `.settings-quota-meter` structure; empty quota-reset row unmounted; sync Pro hint on switch wrap `title` (no second status line); shortcuts render 7 static rows first (fill key bindings async); personalization intro stacks under section head; textarea fixed height + vertical resize; understanding note-count null slot. **Batch 5 (DEF-01/02/10/11/16/17/18/20/23/27) + v1.74 DEF-17:** identity chip icon slot + locked width; Settings section error slot zero-height when idle (content-sized when shown; `aria-live` kept) + toggle snapshot + empty-vault gated by `syncStatusKnown`; Side Panel review entry `div` 32px / hover preview mounts only when page shot ready (no empty shot box; Vault region shot same) / cold-start status two-line min-height; Vault import banner slot + load-more skel spacing; Detail `pageTitle` single-line + meta row; Review multi-section pending + region-confirm-empty fixed height. Side Panel banner stack / offline hint conditional; Vault count loading/error same-height slot; Vault list skeleton margin 0 + tree stride = row+gap (DEF-19); Detail note head 40px + URL `type` skeleton branch (DEF-21/22); GS bookmarks local topology + excerpts Passage-mirrored pending (DEF-24/25). Failures attribute in-field with retry (design standard §5.6 rules 2 / 5 / 8 / 9 / §5.6.1).
- **Account avatar fallback:** IdP `avatarUrl` first; else Yiveno `logo-mark` in a soft circle — **never** email/name first letter. Design standard §6.7.1.
- **Modal Dialog:** Use `AppModal` for blocking confirms/forms; Teleport→`body`; fixed top offset in viewport (not page-height vertical center); Esc + focus trap required; **backdrop click dismiss default OFF** (opt-in only for pure read-only browse; **draft/form modals never opt in**); optional top-right close X via `showCloseButton` (default OFF); footer cancel left / primary filled right; danger confirm initial focus on cancel; no hand-rolled `role=dialog`; no `window.confirm`. Binary confirms use `AppConfirmModal`. Overlay scrim = `--overlay-scrim`. See §6.2.1.
- **Settings quota meter (remaining / battery):** Bar length and % = remaining/limit; taller shorter bar (8px × 5.5rem) on one row with used/remaining copy; `spectrum=battery` accent→danger mix. See §6.2.1a.
- **Section Tabs:** In-page panel switching (Settings / Vault) uses `AppSectionTabs` (ARIA tabs), not Nav. Cross-page nav stays in `AppPageHeader`. See §6.2.2.
- **Toast:** Non-blocking feedback via `AppToastHost` + `useAppToast()`; manual dismiss; pause auto-dismiss on pointerenter/focusin; host must not duplicate `aria-live`; see §6.2.3.
- **Page shells / a11y / component matrix / interaction modes:** design standard §6.3–§6.6 (v1.46). **Page title block:** h1 + subtitle on two lines (no mid-dot same-line). **Dual-pane align axis:** nav capsule left edge = page title left edge; settings group label left = menu icon left (`AppSectionTabs` horizontal track padding 0; tab/group pad `--space-sm`). **Settings / Vault nav:** 13 settings items fit one screen; sticky left rail with `max-height` + own scroll on short viewports; hover `--surface-chrome` vs sliding indicator (`--surface-accent-soft` + accent bar; `transform`; reduced-motion snaps; not inset shadow). **Detail:** outer shell `960px` (matches Vault/Settings chrome) + reading column `720px`; Back to vault with left arrow. Regular buttons / menu triggers / inputs / **icon buttons** → `--radius` 10px (icon buttons: no visible border/outline at rest; batch V5.1); `--radius-full` only chips / selection toolbar shell / switch track / badge dots (avatars & multi-select check marks exempt). **Icon accent (batch V6):** product linear icons / pure icon controls default to `--accent` (hover `--accent-hover`); follow Appearance accent presets; exemptions = semantic tone icons, avatars, favicons, brand marks, multi-select checks, identity chips, dictation cancel. **Disabled** = keep hue + `filter: var(--disabled-filter)` (replaces neutral-chrome / bare opacity; batch V5.1).
- **Detail export / Vault batch selection:** Tap row/card to toggle (overlay circular check at footer favicon slot, no column jump); Vault edit toolbar select-all ↔ deselect-all icons `list_checks` / `list_x`; see design standard §6.2.4.
- **Recall quick feedback:** Follow-up chips + None of these share one strip (chips first; dismiss last, not a pill); chips only when neighborhood ≥2 with cut power (product §7.0 · 1a); see §6.2.7.
- **Vault item card:** `AppVaultItemCard` + `AppVaultItemFavicon`; identify-only (single-line title/excerpt; footer left = 14px favicon + domain / manual placeholder; footer right = saved-at via `formatVaultSavedAt` on flat + bookmark-tree leaves; type via paint/`itemKind` only — excerpt left accent rail, no leading type icons; All/Excerpt/Bookmark tabs share identical card geometry; bookmark-tree may keep favicon in `#leading`, optional title-row「Note」mark); note / page title / updated-at on hover detail; hover-detail attention (active border/fill, others ~0.82 opacity); row actions reserved in-flow (no overlay), slide+fade on hover; see §6.2.5.
- **Vault / Omnibox keyword find:** exact character-match (deterministic; not Side Panel natural-language Recall); Vault result highlight uses the same token set as match selection (`mark` wash, no layout shift); Omnibox suggestions are Chrome-rendered; see design standard §6.2.5.
- **Layout stability:** show/hide must not shift neighbors; prefer disabled / reserved slot / in-place morph over unmount; see §5.5 (Vault toolbar total + export when ready). Async same-row enter/exit or conditional nodes need same-geometry placeholder or fixed-height container (§5.6 rule 9). Acceptance metrics: §5.7 Core Web Vitals.
- Old multi-presets: removed.
- **Extension color mode (2026-12-09):** Settings Appearance `system` / `light` / `dark` (default `system`); resolved onto `data-color-scheme`; overlay `packages/design-tokens/css/dark.css`. **Website does not follow.** New theme-sensitive semantic tokens **must** ship a dark value in `dark.css`. Light values in `brand.css` stay frozen. Design standard §3.3.1.
- **Extension Accent (2026-12-10 S2):** Closed set `sage` (default) / `blue` / `amber` / `rose` / `violet` / `graphite` / `teal` / `terracotta` via `data-accent` + `packages/design-tokens/css/accent.css` (after dark). Only accent triad (+ derived via `var(--accent)`). Pro gradient pinned to Sage. No Custom / font-size / bg-fg. **Website does not follow.** Design standard §3.3.2.

## Typography

| Role                     | Family    | Notes                                                                      |
| ------------------------ | --------- | -------------------------------------------------------------------------- |
| Display / brand wordmark | Fraunces  | Headlines, editorial emphasis; weight 300–500; italic for secondary clause |
| Body / UI                | Work Sans | Controls, nav, captions; weight 300–600                                    |

**Extension dense UI type scale**（设计标准 §4.5；权威 token 在 `brand.css`）

| Semantic | Size                    | Weight | Leading | Role                                                 |
| -------- | ----------------------- | ------ | ------- | ---------------------------------------------------- |
| display  | 28px (`--text-display`) | 600    | 1.3     | Page h1                                              |
| title    | 20px (`--text-title`)   | 600    | 1.3     | Section h2                                           |
| heading  | 14px (`--text-body`)    | 600    | 1.4     | Card content titles                                  |
| label    | 14px (`--text-body`)    | 500    | 1.4     | Interactive labels (links, closed summary, idle tab) |
| meta     | 13px (`--text-meta`)    | 400    | 1.5     | Section copy, status, sync counts                    |
| caption  | 12px (`--text-caption`) | 400    | 1.4     | Hints, secondary lines                               |
| eyebrow  | 12px (`--text-caption`) | 600    | 1.4     | Group labels (muted, `letter-spacing: 0.02em`)       |

| Token                                                                                | Value                     |
| ------------------------------------------------------------------------------------ | ------------------------- |
| `--text-display` / `--text-title` / `--text-body` / `--text-meta` / `--text-caption` | 28 / 20 / 14 / 13 / 12 px |
| `--font-weight-regular` / `--font-weight-medium` / `--font-weight-semibold`          | 400 / 500 / 600           |
| `--leading-tight` / `--leading-snug` / `--leading-relaxed`                           | 1.3 / 1.4 / 1.5           |

Ladder: 28 → 20 → 14 ≈ 1.4×; within a size, weight separates content (600) / interactive (500) / body (400). Max weight for extension UI is **600** (no 700 token).

**Rules**

- Marketing: large confident display + light body; generous line-height.
- Extension / dense product UI: **default Work Sans** (system stack = fallback only; CJK still system); do **not** force Fraunces into every chrome label.
- Avoid fashion-magazine ornament and default Inter/Roboto stacks as brand voice.
- Extension user copy still goes through `t()` / `_locales` (product rule); this file does not replace i18n.

## Layout

- Max content width **1120px** (`--max`); horizontal pad `clamp(28px, 6.5vw, 104px)` (`--pad-x`).
- **Website responsive (Normative):** mobile-first CSS; fluid type/space via `clamp`; one component, not three page variants; no horizontal scroll on forms/cards/mocks.
- **Website breakpoints (closed set):** **640** (md) · **960** (lg) · **1280** (xl, rare). Prefer `min-width` enhancement; prefer content-driven grids (`auto-fit` / `minmax`) before new breakpoints. Detail: design standard §6.1.1.
- Marketing: generous whitespace, asymmetric editorial columns, strong vertical rhythm, thin hairlines.
- First viewport (persuade): brand + one headline + one support line — pure copy, **horizontally centered** on the homepage (no product mock, no waitlist CTA in hero). Product proof lives in later sections (Capture mock + Recall examples). Not a dashboard collage. Homepage H1/H2: no decorative `<br>`; natural wrap on narrow viewports (no nowrap overflow).
- Homepage IA: seven screens — Hero → Boundary (short is/isn't) → Mechanism (Save→Forget→Recall loop demo) → Capture mock → Recall Side Panel mock → Install (Edge/.cn or Chrome/.com; Coming soon until listed; ADR-020) → Trust (privacy only; no email waitlist).
- Product (operate): denser, scannable; same color axis, less editorial theater.
- **Page experience / Core Web Vitals (v1.54–v1.60 · §5.7):** Metrics = LCP / INP / CLS; Lighthouse = lab tool; CrUX = field. **Website:** LCP ≤2.5s · INP ≤200ms · CLS ≤0.1 (Google “good”); measure with Lighthouse before launch + major redesigns — **not** every-batch CI. **Extension:** CLS target ≈0 (local fill, no 0.1 tolerance); do **not** hard-apply LCP/INP (no Lighthouse on `chrome-extension://`; local/SW fill ≠ network LCP). Measure extension CLS via Layout Instability API (`hadRecentInput === false` only) on refresh / tab switch / find / scroll / open settings rail. **DEV** Probe Console hosts a layout-shift observer (session storage; prod DCE). §5.6 = implementation rules (incl. rule 9: same-row enter/exit needs placeholder or fixed-height); §5.7 = acceptance gates. v1.55 CLS batch 1: banner stack / account shell / plan CTA·hint / Vault error count / Detail loading toolbar mirror. v1.56 CLS batch 2: GS sync in-slot / selection-toolbar echo+thumb / identity capsule sizer width. v1.58 DEF-26: selection-toolbar `.saved-echo` empty = `display:none` (no reserved min-height). v1.60 CLS batch 4: Vault/Detail/GS DEF-19/21/22/24/25. New surfaces / major redesigns attach CLS results; website redesigns attach Lighthouse reports (§9.6).

## Elevation & Depth

- Prefer tonal surfaces and 1px borders over stacked shadows.
- Shadows, if any: soft, low opacity, ink-tinted (`--shadow-ink-*`) — never neon glow or glassmorphism stacks.
- Depth communicates hierarchy of **Closest vs nearby**, not “premium AI.”

## Shapes

- Default radius **10px** (`--radius`) for regular buttons, menu triggers, and text inputs (v1.29). Cards/panels: **8–16px** via `--radius-sm`…`--radius-xl`.
- `--radius-full` **only** for filter/follow-up chips, selection-toolbar shell, switch track, badge dots — no pill-everything.
- Interactive hover/focus/active: **no** translate/scale/rotate — use background, opacity, border, outline, state layer (product UI hard rule).

## Components

- **Primary button:** accent fill, on-accent text, radius `--radius` (10px); ~50px tall on marketing CTAs. Website `.ui-btn` uses `var(--radius)` 10px (batch 3E).
- **Secondary:** outline accent / quiet fill — never compete with the primary action when one exists.
- **Recall proof:** clue field + ranked list; Closest visually dominant; personal note/excerpt when showing product truth.
- **Forms:** visible invalid/error/success; calm copy; no spinner circus.
- Icons: prefer familiar Lucide icons in product (inline via `AppIcon`); marketing mockups must not use magnifying-glass as the main “search” metaphor.

## Do's and Don'ts

**Do**

- Lead with find / remember / closest matches / pick.
- Nav AuthNav: signed-out Sign in → `/login`; signed-in avatar/name → `/pricing` (marketing + account chrome). Pricing nav may stay hidden pre-launch.
- Derive product roles on the website; extension consumes Brand Roles directly.
- Keep motion sparse: reveal, result stagger, cursor blink; honor `prefers-reduced-motion`.

**Don't**

- Say or imply “Search” as the product noun in user-facing UI.
- Call user Recall input “query” or “prompt” — use **clue** (see `docs/product/Yiveno-术语表.md`).
- Use brain/robot/neural/glow-orb/magic-wand AI clichés.
- Ship empty Closest/results mocks.
- Treat old forest / blue–purple experiments as brand.
- Redesign palette casually during polish — palette changes are brand changes.
- Add multi-theme skin packs that dilute the single ink–paper–sage axis.
