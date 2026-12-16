/**
 * 扩展目录分层宪法 · 层依赖契约。
 *
 * 权威矩阵：docs/architecture/extension-layer-constitution.md
 * 枚举证据快照：d901c5afd（2026-12-17）· 生产跨层违规 221 / 14 组。
 *
 * 真扫描 extension/src 生产 .ts/.vue（排除 *.test/spec、*.d.ts、tests/）；
 * 不 import 被扫源码、不依赖 dist。
 *
 * 层映射单点：LAYER_MAP / resolveLogicalLayer —— 批 2 将 infrastructure/ui
 * 迁到 src/ui 时只改此处。
 */
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { dirname, join, relative, resolve, sep } from 'node:path'

import { describe, expect, it } from 'vitest'

/** 本文件在 extension/src/tests/；上一级 = src。 */
const SRC_ROOT = join(import.meta.dirname, '..')

/**
 * 逻辑层映射单点（批 2 ui 物理迁移时只改这里）。
 * - infrastructure/ui → ui
 * - infrastructure/messaging → infrastructure/messaging（网关子层）
 * - infrastructure 其余 → infrastructure
 * - 其它以 src 一级目录为层
 */
const LAYER_MAP = {
  /** ui 现址前缀；迁到 src/ui 后改为 'ui/' 或删除特殊分支。 */
  uiPathPrefix: 'infrastructure/ui/',
  messagingPathPrefix: 'infrastructure/messaging/'
} as const

const KNOWN_TOPS = new Set([
  'core',
  'application',
  'infrastructure',
  'background',
  'pages',
  'content',
  'offscreen',
  'dev',
  'styles',
  'tests'
])

/** 处置分档（与宪法 §4 一致）。 */
type DisposalTier = '随改动收敛' | '优先清理' | '批2迁移相关'

type MatrixAllowRow = {
  from: string
  toLayer: string
  count: number
  tier: DisposalTier
}

/**
 * 矩阵违规 allowlist：源文件 → 目标层 → 边数。
 * 只许减少不许新增；修复后须同步删行 / 降 count。
 */
const MATRIX_ALLOWLIST: readonly MatrixAllowRow[] = [
  { from: 'background/handlers/message-handler.ts', toLayer: 'dev', count: 1, tier: '优先清理' },
  { from: 'background/main.ts', toLayer: 'dev', count: 1, tier: '优先清理' },
  {
    from: 'content/selection-toolbar/main.ts',
    toLayer: 'infrastructure',
    count: 7,
    tier: '随改动收敛'
  },
  { from: 'content/selection-toolbar/main.ts', toLayer: 'ui', count: 4, tier: '随改动收敛' },
  {
    from: 'content/selection-toolbar/region-capture.ts',
    toLayer: 'infrastructure',
    count: 1,
    tier: '随改动收敛'
  },
  {
    from: 'content/selection-toolbar/region-capture.ts',
    toLayer: 'ui',
    count: 1,
    tier: '随改动收敛'
  },
  {
    from: 'content/selection-toolbar/selection-toolbar-shadow-styles.ts',
    toLayer: 'ui',
    count: 1,
    tier: '随改动收敛'
  },
  {
    from: 'content/selection-toolbar/voice-feedback-banner.ts',
    toLayer: 'ui',
    count: 2,
    tier: '随改动收敛'
  },
  {
    from: 'core/behavior/rank-behavior-domains.ts',
    toLayer: 'infrastructure',
    count: 1,
    tier: '随改动收敛'
  },
  {
    from: 'core/dreaming/build-daily-review.ts',
    toLayer: 'infrastructure',
    count: 1,
    tier: '随改动收敛'
  },
  {
    from: 'core/messaging/account-sync-messages.ts',
    toLayer: 'infrastructure',
    count: 1,
    tier: '随改动收敛'
  },
  {
    from: 'core/portrait/compile-portrait-facts-core.ts',
    toLayer: 'infrastructure',
    count: 2,
    tier: '随改动收敛'
  },
  {
    from: 'core/recall/keyword-filter.ts',
    toLayer: 'infrastructure',
    count: 1,
    tier: '随改动收敛'
  },
  { from: 'core/recall/note-match.ts', toLayer: 'infrastructure', count: 4, tier: '随改动收敛' },
  {
    from: 'core/settings/user-settings.ts',
    toLayer: 'infrastructure',
    count: 1,
    tier: '随改动收敛'
  },
  {
    from: 'infrastructure/auth/account-scoped-cache-registry.ts',
    toLayer: 'application',
    count: 5,
    tier: '随改动收敛'
  },
  {
    from: 'infrastructure/auth/clear-legacy-anonymous-device-session.ts',
    toLayer: 'application',
    count: 1,
    tier: '随改动收敛'
  },
  {
    from: 'infrastructure/auth/device-invalid-remap.ts',
    toLayer: 'application',
    count: 1,
    tier: '随改动收敛'
  },
  {
    from: 'infrastructure/auth/device-invalid-remap.ts',
    toLayer: 'background',
    count: 1,
    tier: '随改动收敛'
  },
  {
    from: 'infrastructure/ui/AppAccountIdentityChip.vue',
    toLayer: 'infrastructure',
    count: 1,
    tier: '批2迁移相关'
  },
  {
    from: 'infrastructure/ui/AppModal.vue',
    toLayer: 'infrastructure',
    count: 1,
    tier: '批2迁移相关'
  },
  { from: 'infrastructure/ui/AppPageHeader.vue', toLayer: 'dev', count: 1, tier: '优先清理' },
  {
    from: 'infrastructure/ui/AppPageHeader.vue',
    toLayer: 'infrastructure',
    count: 6,
    tier: '批2迁移相关'
  },
  {
    from: 'infrastructure/ui/AppToast.vue',
    toLayer: 'infrastructure',
    count: 1,
    tier: '批2迁移相关'
  },
  {
    from: 'infrastructure/ui/AppVaultItemFavicon.vue',
    toLayer: 'infrastructure',
    count: 1,
    tier: '批2迁移相关'
  },
  {
    from: 'infrastructure/ui/color-mode/install-extension-color-mode.ts',
    toLayer: 'infrastructure',
    count: 2,
    tier: '批2迁移相关'
  },
  { from: 'pages/detail/Detail.vue', toLayer: 'infrastructure', count: 4, tier: '随改动收敛' },
  {
    from: 'pages/detail/excerpt-markdown/excerpt-media-failure-copy.ts',
    toLayer: 'application',
    count: 1,
    tier: '随改动收敛'
  },
  {
    from: 'pages/detail/excerpt-markdown/excerpt-media-failure-copy.ts',
    toLayer: 'infrastructure',
    count: 1,
    tier: '随改动收敛'
  },
  {
    from: 'pages/detail/excerpt-markdown/excerpt-media-session.ts',
    toLayer: 'application',
    count: 1,
    tier: '随改动收敛'
  },
  {
    from: 'pages/detail/excerpt-markdown/excerpt-media-session.ts',
    toLayer: 'infrastructure',
    count: 1,
    tier: '随改动收敛'
  },
  {
    from: 'pages/detail/excerpt-markdown/ExcerptRemoteImage.vue',
    toLayer: 'application',
    count: 1,
    tier: '随改动收敛'
  },
  {
    from: 'pages/detail/excerpt-markdown/ExcerptRemoteImage.vue',
    toLayer: 'infrastructure',
    count: 1,
    tier: '随改动收敛'
  },
  {
    from: 'pages/detail/excerpt-markdown/ExcerptRemoteImagePlaceholder.vue',
    toLayer: 'application',
    count: 1,
    tier: '随改动收敛'
  },
  {
    from: 'pages/detail/excerpt-markdown/ExcerptRemoteImagePlaceholder.vue',
    toLayer: 'infrastructure',
    count: 1,
    tier: '随改动收敛'
  },
  { from: 'pages/detail/main.ts', toLayer: 'infrastructure', count: 1, tier: '随改动收敛' },
  {
    from: 'pages/getting-started/getting-started-progress.ts',
    toLayer: 'infrastructure',
    count: 1,
    tier: '随改动收敛'
  },
  {
    from: 'pages/getting-started/GettingStarted.vue',
    toLayer: 'infrastructure',
    count: 6,
    tier: '随改动收敛'
  },
  {
    from: 'pages/getting-started/GettingStartedBookmarksPanel.vue',
    toLayer: 'infrastructure',
    count: 7,
    tier: '随改动收敛'
  },
  {
    from: 'pages/getting-started/GettingStartedExcerptsPanel.vue',
    toLayer: 'infrastructure',
    count: 5,
    tier: '随改动收敛'
  },
  {
    from: 'pages/getting-started/GettingStartedPassage.vue',
    toLayer: 'infrastructure',
    count: 2,
    tier: '随改动收敛'
  },
  {
    from: 'pages/getting-started/GettingStartedRecallPanel.vue',
    toLayer: 'infrastructure',
    count: 1,
    tier: '随改动收敛'
  },
  { from: 'pages/getting-started/main.ts', toLayer: 'content', count: 1, tier: '随改动收敛' },
  {
    from: 'pages/getting-started/main.ts',
    toLayer: 'infrastructure',
    count: 3,
    tier: '随改动收敛'
  },
  {
    from: 'pages/getting-started/use-getting-started-in-page-recall.ts',
    toLayer: 'infrastructure',
    count: 3,
    tier: '随改动收敛'
  },
  { from: 'pages/review/main.ts', toLayer: 'infrastructure', count: 1, tier: '随改动收敛' },
  { from: 'pages/review/ReviewPage.vue', toLayer: 'infrastructure', count: 2, tier: '随改动收敛' },
  { from: 'pages/settings/main.ts', toLayer: 'infrastructure', count: 1, tier: '随改动收敛' },
  {
    from: 'pages/settings/SelectionToolbarActionsEditor.vue',
    toLayer: 'infrastructure',
    count: 1,
    tier: '随改动收敛'
  },
  { from: 'pages/settings/Settings.vue', toLayer: 'infrastructure', count: 1, tier: '随改动收敛' },
  {
    from: 'pages/settings/SettingsPersonalizationPanel.vue',
    toLayer: 'infrastructure',
    count: 4,
    tier: '随改动收敛'
  },
  {
    from: 'pages/settings/SettingsSectionPanels.vue',
    toLayer: 'infrastructure',
    count: 2,
    tier: '随改动收敛'
  },
  {
    from: 'pages/settings/use-settings-page.ts',
    toLayer: 'application',
    count: 4,
    tier: '随改动收敛'
  },
  {
    from: 'pages/settings/use-settings-page.ts',
    toLayer: 'infrastructure',
    count: 21,
    tier: '随改动收敛'
  },
  {
    from: 'pages/shared/LoginMigrationDialog.vue',
    toLayer: 'application',
    count: 1,
    tier: '随改动收敛'
  },
  {
    from: 'pages/shared/LoginMigrationDialog.vue',
    toLayer: 'infrastructure',
    count: 1,
    tier: '随改动收敛'
  },
  {
    from: 'pages/shared/use-login-migration-dialog.ts',
    toLayer: 'application',
    count: 2,
    tier: '随改动收敛'
  },
  {
    from: 'pages/shared/use-login-migration-dialog.ts',
    toLayer: 'infrastructure',
    count: 3,
    tier: '随改动收敛'
  },
  {
    from: 'pages/sidepanel/components/ColdStartGate.vue',
    toLayer: 'infrastructure',
    count: 1,
    tier: '随改动收敛'
  },
  {
    from: 'pages/sidepanel/components/PortraitPanel.vue',
    toLayer: 'infrastructure',
    count: 1,
    tier: '随改动收敛'
  },
  {
    from: 'pages/sidepanel/components/RecallComposer.vue',
    toLayer: 'infrastructure',
    count: 1,
    tier: '随改动收敛'
  },
  {
    from: 'pages/sidepanel/components/RecallConversation.vue',
    toLayer: 'infrastructure',
    count: 1,
    tier: '随改动收敛'
  },
  {
    from: 'pages/sidepanel/components/RecallPageContextControls.vue',
    toLayer: 'infrastructure',
    count: 2,
    tier: '随改动收敛'
  },
  {
    from: 'pages/sidepanel/composer/clue-editor-dom.ts',
    toLayer: 'infrastructure',
    count: 1,
    tier: '随改动收敛'
  },
  {
    from: 'pages/sidepanel/composer/ClueFormattedText.vue',
    toLayer: 'infrastructure',
    count: 1,
    tier: '随改动收敛'
  },
  {
    from: 'pages/sidepanel/composer/enrich-clue-url-chips.ts',
    toLayer: 'infrastructure',
    count: 1,
    tier: '随改动收敛'
  },
  { from: 'pages/sidepanel/main.ts', toLayer: 'infrastructure', count: 1, tier: '随改动收敛' },
  {
    from: 'pages/sidepanel/recall-match-card.ts',
    toLayer: 'infrastructure',
    count: 1,
    tier: '随改动收敛'
  },
  {
    from: 'pages/sidepanel/recall-outcome-lazy.ts',
    toLayer: 'application',
    count: 2,
    tier: '随改动收敛'
  },
  {
    from: 'pages/sidepanel/recall-result-card-helpers.ts',
    toLayer: 'infrastructure',
    count: 1,
    tier: '随改动收敛'
  },
  {
    from: 'pages/sidepanel/RecallCardHoverPreview.vue',
    toLayer: 'infrastructure',
    count: 3,
    tier: '随改动收敛'
  },
  {
    from: 'pages/sidepanel/RecallResultCard.vue',
    toLayer: 'infrastructure',
    count: 3,
    tier: '随改动收敛'
  },
  {
    from: 'pages/sidepanel/resolve-website-connect-failed-copy.ts',
    toLayer: 'infrastructure',
    count: 1,
    tier: '随改动收敛'
  },
  { from: 'pages/sidepanel/SidePanel.vue', toLayer: 'application', count: 1, tier: '随改动收敛' },
  {
    from: 'pages/sidepanel/SidePanel.vue',
    toLayer: 'infrastructure',
    count: 17,
    tier: '随改动收敛'
  },
  {
    from: 'pages/sidepanel/use-composer-speech-dictation.ts',
    toLayer: 'infrastructure',
    count: 5,
    tier: '随改动收敛'
  },
  {
    from: 'pages/sidepanel/use-recall-outcome-session.ts',
    toLayer: 'infrastructure',
    count: 2,
    tier: '随改动收敛'
  },
  {
    from: 'pages/sidepanel/use-recall-result-cards.ts',
    toLayer: 'infrastructure',
    count: 3,
    tier: '随改动收敛'
  },
  {
    from: 'pages/sidepanel/use-recall-shell-scroll.ts',
    toLayer: 'infrastructure',
    count: 1,
    tier: '随改动收敛'
  },
  {
    from: 'pages/sidepanel/use-recall-visible-progress.ts',
    toLayer: 'infrastructure',
    count: 1,
    tier: '随改动收敛'
  },
  {
    from: 'pages/sidepanel/use-sidepanel-cold-start.ts',
    toLayer: 'infrastructure',
    count: 6,
    tier: '随改动收敛'
  },
  {
    from: 'pages/sidepanel/use-voice-input-meter.ts',
    toLayer: 'infrastructure',
    count: 1,
    tier: '随改动收敛'
  },
  {
    from: 'pages/vault/bookmark-vault-tree-expanded.ts',
    toLayer: 'infrastructure',
    count: 1,
    tier: '随改动收敛'
  },
  {
    from: 'pages/vault/BookmarkVaultTree.vue',
    toLayer: 'infrastructure',
    count: 1,
    tier: '随改动收敛'
  },
  {
    from: 'pages/vault/BookmarkVaultTreeRow.vue',
    toLayer: 'infrastructure',
    count: 2,
    tier: '随改动收敛'
  },
  {
    from: 'pages/vault/ExcerptVaultList.vue',
    toLayer: 'infrastructure',
    count: 1,
    tier: '随改动收敛'
  },
  { from: 'pages/vault/main.ts', toLayer: 'infrastructure', count: 1, tier: '随改动收敛' },
  {
    from: 'pages/vault/ManualExcerptCaptureModal.vue',
    toLayer: 'infrastructure',
    count: 1,
    tier: '随改动收敛'
  },
  {
    from: 'pages/vault/vault-auto-extract-index.ts',
    toLayer: 'infrastructure',
    count: 1,
    tier: '随改动收敛'
  },
  {
    from: 'pages/vault/vault-excerpt-list-rows.ts',
    toLayer: 'infrastructure',
    count: 2,
    tier: '随改动收敛'
  },
  {
    from: 'pages/vault/vault-item-hover-detail.ts',
    toLayer: 'infrastructure',
    count: 1,
    tier: '随改动收敛'
  },
  { from: 'pages/vault/Vault.vue', toLayer: 'infrastructure', count: 7, tier: '随改动收敛' },
  {
    from: 'pages/vault/VaultExcerptMediaRepairBar.vue',
    toLayer: 'infrastructure',
    count: 3,
    tier: '随改动收敛'
  },
  {
    from: 'pages/vault/VaultItemHoverDetailCard.vue',
    toLayer: 'infrastructure',
    count: 1,
    tier: '随改动收敛'
  },
  {
    from: 'pages/vault/VaultResultContent.vue',
    toLayer: 'infrastructure',
    count: 1,
    tier: '随改动收敛'
  },
  { from: 'styles/bootstrap-extension-ui.ts', toLayer: 'dev', count: 1, tier: '优先清理' },
  {
    from: 'styles/bootstrap-extension-ui.ts',
    toLayer: 'infrastructure',
    count: 1,
    tier: '随改动收敛'
  },
  { from: 'styles/bootstrap-extension-ui.ts', toLayer: 'ui', count: 2, tier: '批2迁移相关' }
]

/** 期望分组计数（快照 d901c5afd）。 */
const EXPECTED_GROUP_COUNTS: Readonly<Record<string, number>> = {
  'pages->infrastructure': 152,
  'pages->application': 14,
  'ui->infrastructure': 12,
  'core->infrastructure': 11,
  'content->infrastructure': 8,
  'content->ui': 8,
  'infrastructure->application': 7,
  'background->dev': 2,
  'styles->ui': 2,
  'infrastructure->background': 1,
  'ui->dev': 1,
  'pages->content': 1,
  'styles->infrastructure': 1,
  'styles->dev': 1
}

/** ui → infrastructure/messaging 允许网关边（文件级）。 */
const UI_MESSAGING_ALLOWLIST = ['infrastructure/ui/AppPageHeader.vue'] as const

/** offscreen 外向边聚合 allowlist。 */
const OFFSCREEN_ALLOWLIST: readonly { from: string; toLayer: string; count: number }[] = [
  { from: 'offscreen/offscreen-message.ts', toLayer: 'core', count: 1 },
  { from: 'offscreen/run-speech-dictation.ts', toLayer: 'core', count: 2 },
  { from: 'offscreen/run-speech-dictation.ts', toLayer: 'infrastructure', count: 3 }
]

/** core 内允许的 fetch( 调用点（相对 src）。 */
const CORE_FETCH_ALLOWLIST = ['core/recall/understand/openai-compatible-chat.ts'] as const

type LogicalLayer =
  | 'core'
  | 'application'
  | 'infrastructure'
  | 'infrastructure/messaging'
  | 'ui'
  | 'background'
  | 'pages'
  | 'content'
  | 'offscreen'
  | 'dev'
  | 'styles'
  | 'tests'
  | string

type ImportHit = {
  path: string
  line: number
}

type Edge = {
  from: string
  fromLayer: LogicalLayer
  toLayer: string
  toLayerFine: LogicalLayer
  line: number
  importPath: string
}

function toPosix(p: string): string {
  return p.split(sep).join('/')
}

function resolveLogicalLayer(relPosix: string): LogicalLayer {
  if (relPosix === 'infrastructure/ui' || relPosix.startsWith(LAYER_MAP.uiPathPrefix)) {
    return 'ui'
  }
  if (
    relPosix === 'infrastructure/messaging' ||
    relPosix.startsWith(LAYER_MAP.messagingPathPrefix)
  ) {
    return 'infrastructure/messaging'
  }
  const top = relPosix.split('/')[0] ?? ''
  if (top === 'infrastructure') return 'infrastructure'
  return top
}

/** 违规聚合目标层：非允许的 messaging 边并入 infrastructure（14 组口径）。 */
function aggregateTargetLayer(fine: LogicalLayer): string {
  if (fine === 'infrastructure/messaging') return 'infrastructure'
  return fine
}

function sameLayerFamily(a: LogicalLayer, b: LogicalLayer): boolean {
  if (a === b) return true
  const infra = new Set(['infrastructure', 'infrastructure/messaging'])
  return infra.has(a) && infra.has(b)
}

function isMatrixAllowed(src: LogicalLayer, tgt: LogicalLayer): boolean {
  if (sameLayerFamily(src, tgt)) return true
  if (tgt === 'dev') return false
  const allow: Record<string, ReadonlySet<string>> = {
    core: new Set(['core']),
    application: new Set(['core', 'infrastructure', 'infrastructure/messaging']),
    infrastructure: new Set(['core']),
    'infrastructure/messaging': new Set(['core']),
    ui: new Set(['core', 'styles', 'infrastructure/messaging']),
    background: new Set(['application', 'core', 'infrastructure', 'infrastructure/messaging']),
    pages: new Set(['ui', 'styles', 'core', 'infrastructure/messaging']),
    content: new Set(['core', 'styles']),
    offscreen: new Set(),
    styles: new Set()
  }
  const set = allow[src]
  if (!set) return true
  return set.has(tgt)
}

function stripComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, '\n').replace(/(^|[^:])\/\/.*$/gm, '$1')
}

function extractVueScript(source: string): string {
  const scripts: string[] = []
  const re = /<script\b[^>]*>([\s\S]*?)<\/script>/gi
  for (const m of source.matchAll(re)) {
    scripts.push(m[1] ?? '')
  }
  return scripts.join('\n')
}

/**
 * 去掉字符串 / 模板字面量（保留插值表达式），避免夹具假阳性。
 * 用于 core 纯度扫描；import 路径提取在注释剥离后的原文上做。
 */
function stripStringLiterals(source: string): string {
  let out = ''
  let i = 0
  while (i < source.length) {
    const ch = source[i]
    if (ch === "'" || ch === '"') {
      const quote = ch
      out += ' '
      i++
      while (i < source.length) {
        if (source[i] === '\\') {
          out += '  '
          i += 2
          continue
        }
        if (source[i] === quote) {
          out += ' '
          i++
          break
        }
        out += ' '
        i++
      }
      continue
    }
    if (ch === '`') {
      out += ' '
      i++
      while (i < source.length) {
        if (source[i] === '\\') {
          out += '  '
          i += 2
          continue
        }
        if (source[i] === '`') {
          out += ' '
          i++
          break
        }
        if (source[i] === '$' && source[i + 1] === '{') {
          out += '  '
          i += 2
          let depth = 1
          while (i < source.length && depth > 0) {
            const c = source[i]
            if (c === '{') depth++
            else if (c === '}') depth--
            if (depth > 0) out += c
            else out += ' '
            i++
          }
          continue
        }
        out += ' '
        i++
      }
      continue
    }
    out += ch
    i++
  }
  return out
}

function extractImportPaths(source: string): ImportHit[] {
  const code = stripComments(source)
  const hits: ImportHit[] = []
  const seen = new Set<string>()
  const lineAt = (idx: number): number => code.slice(0, idx).split('\n').length

  const patterns: RegExp[] = [
    /\bimport\s*['"]([^'"]+)['"]/g,
    /\bimport\s+(?:type\s+)?(?:\{[^}]*\}|\*\s+as\s+\w+|\w+)(?:\s*,\s*(?:\{[^}]*\}|\*\s+as\s+\w+|\w+))?\s+from\s*['"]([^'"]+)['"]/g,
    /\bexport\s+(?:type\s+)?(?:\{[^}]*\}|\*(?:\s+as\s+\w+)?)\s+from\s*['"]([^'"]+)['"]/g,
    /\bimport\s*\(\s*['"]([^'"]+)['"]\s*\)/g
  ]

  for (const re of patterns) {
    for (const m of code.matchAll(re)) {
      const idx = m.index ?? 0
      if (re.source.includes('\\(')) {
        const before = code.slice(Math.max(0, idx - 16), idx)
        if (/\btypeof\s*$/.test(before)) continue
      }
      const importPath = m[1]
      if (!importPath) continue
      const key = `${idx}|${importPath}`
      if (seen.has(key)) continue
      seen.add(key)
      hits.push({ path: importPath, line: lineAt(idx) })
    }
  }
  return hits
}

function resolveImportToSrcRel(fromRel: string, importPath: string): string | null {
  if (importPath.startsWith('@/')) {
    return importPath.slice(2).replace(/\.(ts|tsx|vue|js|mjs|cjs)$/, '')
  }
  if (importPath.startsWith('.')) {
    const abs = resolve(SRC_ROOT, dirname(fromRel), importPath)
    const rel = toPosix(relative(SRC_ROOT, abs))
    if (rel.startsWith('..')) return null
    return rel.replace(/\.(ts|tsx|vue|js|mjs|cjs)$/, '')
  }
  return null
}

function walkProductionFiles(): Array<{ abs: string; rel: string }> {
  const out: Array<{ abs: string; rel: string }> = []
  function walk(dir: string): void {
    for (const name of readdirSync(dir)) {
      const abs = join(dir, name)
      const st = statSync(abs)
      if (st.isDirectory()) {
        walk(abs)
        continue
      }
      const lower = name.toLowerCase()
      if (!lower.endsWith('.ts') && !lower.endsWith('.vue')) continue
      if (lower.endsWith('.d.ts')) continue
      if (lower.includes('.test.') || lower.includes('.spec.')) continue
      const rel = toPosix(relative(SRC_ROOT, abs))
      if (rel.startsWith('tests/')) continue
      out.push({ abs, rel })
    }
  }
  walk(SRC_ROOT)
  return out
}

function scanEdges(): {
  matrix: Edge[]
  offscreen: Edge[]
  uiMessaging: Edge[]
} {
  const matrix: Edge[] = []
  const offscreen: Edge[] = []
  const uiMessaging: Edge[] = []

  for (const { abs, rel } of walkProductionFiles()) {
    const top = rel.split('/')[0] ?? ''
    if (!KNOWN_TOPS.has(top)) continue
    const srcLayer = resolveLogicalLayer(rel)
    if (srcLayer === 'dev' || srcLayer === 'tests') continue

    let source = readFileSync(abs, 'utf8')
    if (rel.endsWith('.vue')) {
      source = extractVueScript(source)
      if (!source) continue
    }

    for (const hit of extractImportPaths(source)) {
      const resolved = resolveImportToSrcRel(rel, hit.path)
      if (resolved == null) continue
      const tgtTop = resolved.split('/')[0] ?? ''
      if (!KNOWN_TOPS.has(tgtTop)) continue
      const tgtFine = resolveLogicalLayer(resolved)
      if (sameLayerFamily(srcLayer, tgtFine)) continue

      if (srcLayer === 'ui' && tgtFine === 'infrastructure/messaging') {
        uiMessaging.push({
          from: rel,
          fromLayer: srcLayer,
          toLayer: 'infrastructure/messaging',
          toLayerFine: tgtFine,
          line: hit.line,
          importPath: hit.path
        })
        continue
      }

      if (isMatrixAllowed(srcLayer, tgtFine)) continue

      const edge: Edge = {
        from: rel,
        fromLayer: srcLayer,
        toLayer: aggregateTargetLayer(tgtFine),
        toLayerFine: tgtFine,
        line: hit.line,
        importPath: hit.path
      }

      if (srcLayer === 'offscreen') {
        offscreen.push(edge)
        continue
      }
      matrix.push(edge)
    }
  }

  return { matrix, offscreen, uiMessaging }
}

function aggregateFileTarget(edges: Edge[]): Map<string, Edge[]> {
  const map = new Map<string, Edge[]>()
  for (const e of edges) {
    const key = `${e.from}\t${e.toLayer}`
    const list = map.get(key)
    if (list) list.push(e)
    else map.set(key, [e])
  }
  return map
}

function formatEdgeDetail(e: Edge): string {
  return `${e.from}:${e.line} -> ${e.toLayerFine} (${e.importPath})`
}

describe('extension 层依赖宪法契约', () => {
  const scanned = scanEdges()

  it('矩阵违规与 allowlist 逐项相等（221 / 14 组；只许减少）', () => {
    const agg = aggregateFileTarget(scanned.matrix)
    const actualRows = [...agg.entries()]
      .map(([key, list]) => {
        const [from, toLayer] = key.split('\t')
        return {
          from: from!,
          toLayer: toLayer!,
          count: list.length,
          fromLayer: list[0]!.fromLayer
        }
      })
      .sort((a, b) => a.from.localeCompare(b.from) || a.toLayer.localeCompare(b.toLayer))

    const expectedMap = new Map<string, MatrixAllowRow>(
      MATRIX_ALLOWLIST.map(r => [`${r.from}\t${r.toLayer}`, r])
    )
    const actualMap = new Map(actualRows.map(r => [`${r.from}\t${r.toLayer}`, r]))

    const extras: string[] = []
    const missing: string[] = []
    const countMismatch: string[] = []

    for (const [key, actual] of actualMap) {
      const exp = expectedMap.get(key)
      if (!exp) {
        const edges = agg.get(key) ?? []
        extras.push(
          `新增 ${actual.from} -> ${actual.toLayer} x${actual.count}: ${edges.map(formatEdgeDetail).join('; ')}`
        )
        continue
      }
      if (actual.count !== exp.count) {
        const edges = agg.get(key) ?? []
        countMismatch.push(
          `${actual.from} -> ${actual.toLayer}: 期望 ${exp.count} 实际 ${actual.count}; ${edges.map(formatEdgeDetail).join('; ')}`
        )
      }
    }
    for (const [key, exp] of expectedMap) {
      if (!actualMap.has(key)) {
        missing.push(
          `allowlist 残留（文件已无此违规）: ${exp.from} -> ${exp.toLayer} x${exp.count} [${exp.tier}]`
        )
      }
    }

    const total = scanned.matrix.length
    const groups = new Map<string, number>()
    for (const e of scanned.matrix) {
      const g = `${e.fromLayer}->${e.toLayer}`
      groups.set(g, (groups.get(g) ?? 0) + 1)
    }

    const groupMismatch: string[] = []
    for (const [g, n] of Object.entries(EXPECTED_GROUP_COUNTS)) {
      if ((groups.get(g) ?? 0) !== n) {
        groupMismatch.push(`${g}: 期望 ${n} 实际 ${groups.get(g) ?? 0}`)
      }
    }
    for (const [g, n] of groups) {
      if (!(g in EXPECTED_GROUP_COUNTS)) {
        groupMismatch.push(`意外分组 ${g}: ${n}`)
      }
    }

    const problems = [...extras, ...missing, ...countMismatch, ...groupMismatch]
    expect(problems, ['层依赖矩阵漂移:', ...problems, `合计实际=${total}`].join('\n')).toEqual([])
    expect(total).toBe(221)
    expect(groups.size).toBe(14)
  })

  it('core 纯度：禁 chrome.* 运行时 / indexedDB / vue import；fetch 仅 allowlist', () => {
    const chromeHits: string[] = []
    const idbHits: string[] = []
    const vueHits: string[] = []
    const fetchHits: string[] = []

    for (const { abs, rel } of walkProductionFiles()) {
      if (!rel.startsWith('core/')) continue
      let source = readFileSync(abs, 'utf8')
      if (rel.endsWith('.vue')) source = extractVueScript(source)

      // vue import：在注释剥离后的 import 扫描
      for (const hit of extractImportPaths(source)) {
        if (hit.path === 'vue' || hit.path.startsWith('vue/')) {
          vueHits.push(`${rel}:${hit.line} import '${hit.path}'`)
        }
      }

      const code = stripStringLiterals(stripComments(source))
      const lineAt = (idx: number): number => code.slice(0, idx).split('\n').length

      for (const m of code.matchAll(/\bchrome\./g)) {
        chromeHits.push(`${rel}:${lineAt(m.index ?? 0)} chrome.`)
      }
      for (const m of code.matchAll(/\bindexedDB\b/g)) {
        idbHits.push(`${rel}:${lineAt(m.index ?? 0)} indexedDB`)
      }
      for (const m of code.matchAll(/\bfetch\s*\(/g)) {
        const line = lineAt(m.index ?? 0)
        if ((CORE_FETCH_ALLOWLIST as readonly string[]).includes(rel)) continue
        fetchHits.push(`${rel}:${line} fetch(`)
      }
    }

    // allowlist 文件必须仍存在至少一处 fetch(
    for (const allow of CORE_FETCH_ALLOWLIST) {
      const abs = join(SRC_ROOT, allow)
      const code = stripStringLiterals(stripComments(readFileSync(abs, 'utf8')))
      expect(code, `core fetch allowlist 文件应仍含 fetch(: ${allow}`).toMatch(/\bfetch\s*\(/)
    }

    expect(
      [...chromeHits, ...idbHits, ...vueHits, ...fetchHits],
      ['core 纯度漂移:', ...chromeHits, ...idbHits, ...vueHits, ...fetchHits].join('\n')
    ).toEqual([])
  })

  it('特殊边：ui→messaging 仅 allowlist；offscreen 外向仅 allowlist', () => {
    const uiMsgFiles = [...new Set(scanned.uiMessaging.map(e => e.from))].sort()
    const uiMsgExtras = scanned.uiMessaging.filter(
      e => !(UI_MESSAGING_ALLOWLIST as readonly string[]).includes(e.from)
    )
    const uiMsgMissing = UI_MESSAGING_ALLOWLIST.filter(
      f => !scanned.uiMessaging.some(e => e.from === f)
    )

    expect(
      [
        ...uiMsgExtras.map(formatEdgeDetail),
        ...uiMsgMissing.map(f => `allowlist 残留 ui messaging: ${f}`)
      ],
      [
        `ui→messaging 期望文件 ${UI_MESSAGING_ALLOWLIST.join(', ')} 实际 ${uiMsgFiles.join(', ') || '(无)'}`,
        ...uiMsgExtras.map(formatEdgeDetail)
      ].join('\n')
    ).toEqual([])
    expect(scanned.uiMessaging.length).toBe(1)

    const offAgg = aggregateFileTarget(scanned.offscreen)
    const offActual = [...offAgg.entries()].map(([key, list]) => {
      const [from, toLayer] = key.split('\t')
      return { from: from!, toLayer: toLayer!, count: list.length, edges: list }
    })
    const offExpected = new Map<string, (typeof OFFSCREEN_ALLOWLIST)[number]>(
      OFFSCREEN_ALLOWLIST.map(r => [`${r.from}\t${r.toLayer}`, r])
    )
    const offProblems: string[] = []
    for (const row of offActual) {
      const key = `${row.from}\t${row.toLayer}`
      const exp = offExpected.get(key)
      if (!exp) {
        offProblems.push(`新增 offscreen ${row.edges.map(formatEdgeDetail).join('; ')}`)
      } else if (exp.count !== row.count) {
        offProblems.push(
          `offscreen ${row.from} -> ${row.toLayer}: 期望 ${exp.count} 实际 ${row.count}; ${row.edges.map(formatEdgeDetail).join('; ')}`
        )
      }
    }
    for (const [key, exp] of offExpected) {
      if (!offAgg.has(key)) {
        offProblems.push(`allowlist 残留 offscreen: ${exp.from} -> ${exp.toLayer} x${exp.count}`)
      }
    }
    expect(offProblems, ['offscreen 特殊边漂移:', ...offProblems].join('\n')).toEqual([])
    expect(scanned.offscreen.length).toBe(6)
  })
})
