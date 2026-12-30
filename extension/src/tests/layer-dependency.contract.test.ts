/**
 * 扩展目录分层宪法 · 层依赖契约。
 *
 * 权威矩阵：yiveno-docs/specs/architecture/extension-layer-constitution.md
 * 枚举证据快照：0db879dd（2026-12-17 修订批基线）· 精确锁边；矩阵违规只许减少。
 *
 * 真扫描 extension/src 生产源码（.ts/.tsx/.vue/.js/.mjs/.mts/.css；
 * 排除 *.test/spec、*.d.ts、*.fixture.*、*.gen.ts、tests/、fixtures/）；
 * 不 import 被扫源码、不依赖 dist。
 *
 * 层映射单点：LAYER_MAP / resolveLogicalLayer —— ui 现址 src/ui；
 * infrastructure/{messaging,i18n,logging,debug} 为横切子层常量。
 */
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { dirname, join, relative, resolve, sep } from 'node:path'

import { describe, expect, it } from 'vitest'

/** 本文件在 extension/src/tests/；上一级 = src。 */
const SRC_ROOT = join(import.meta.dirname, '..')

/**
 * 逻辑层映射单点。
 * - ui/ → ui
 * - infrastructure/{messaging,i18n,logging} → 横切子层（同待遇；仅依赖 core 与彼此）
 * - infrastructure 其余 → infrastructure
 * - 其它以 src 一级目录为层
 */
const LAYER_MAP = {
  /** ui 现址前缀（src/ui）。 */
  uiPathPrefix: 'ui/',
  /** 横切子层前缀（单点常量）。 */
  crossCuttingPrefixes: [
    'infrastructure/messaging/',
    'infrastructure/i18n/',
    'infrastructure/logging/',
    'infrastructure/debug/'
  ] as const
} as const

const CROSS_CUTTING_LAYERS = new Set([
  'infrastructure/messaging',
  'infrastructure/i18n',
  'infrastructure/logging',
  'infrastructure/debug'
])

const KNOWN_TOPS = new Set([
  'core',
  'application',
  'infrastructure',
  'ui',
  'background',
  'pages',
  'content',
  'offscreen',
  'dev',
  'styles',
  'tests'
])

/** 处置分档（与宪法 §4 一致）。 */
type DisposalTier = '随改动收敛' | '优先清理' | 'ui原语存量' | '框架无关原语存量'

type PreciseEdgeAllow = {
  from: string
  to: string
  tier: DisposalTier
  /** import type / typeof import() / type X = import() */
  typeOnly?: boolean
}

/**
 * 矩阵违规精确锁边：(from, targetRelPath)。
 * 新增 / 消失 / 换血都红；失败信息列 file:line。
 */
const MATRIX_EDGE_ALLOWLIST: readonly PreciseEdgeAllow[] = [
  {
    from: 'content/selection-toolbar/region-capture.ts',
    to: 'ui/color-mode/apply-color-scheme',
    tier: '框架无关原语存量'
  },
  {
    from: 'content/selection-toolbar/selection-toolbar-actions-region.ts',
    to: 'infrastructure/browser/active-tab-reader',
    tier: '随改动收敛'
  },
  {
    from: 'content/selection-toolbar/selection-toolbar-actions.ts',
    to: 'infrastructure/browser/active-tab-reader',
    tier: '随改动收敛'
  },
  {
    from: 'content/selection-toolbar/selection-toolbar-actions.ts',
    to: 'infrastructure/storage/first-recall-onboarding-storage',
    tier: '随改动收敛'
  },
  {
    from: 'content/selection-toolbar/selection-toolbar-events.ts',
    to: 'infrastructure/browser/active-tab-reader',
    tier: '随改动收敛'
  },
  {
    from: 'content/selection-toolbar/selection-toolbar-render-panels.ts',
    to: 'infrastructure/browser/active-tab-reader',
    tier: '随改动收敛'
  },
  {
    from: 'content/selection-toolbar/selection-toolbar-render-panels.ts',
    to: 'ui/icons/memory-type-icons',
    tier: '框架无关原语存量'
  },
  {
    from: 'content/selection-toolbar/selection-toolbar-render.ts',
    to: 'infrastructure/browser/active-tab-reader',
    tier: '随改动收敛'
  },
  {
    from: 'content/selection-toolbar/selection-toolbar-render.ts',
    to: 'ui/color-mode/apply-accent-preference',
    tier: '框架无关原语存量'
  },
  {
    from: 'content/selection-toolbar/selection-toolbar-render.ts',
    to: 'ui/color-mode/apply-color-scheme',
    tier: '框架无关原语存量'
  },
  {
    from: 'content/selection-toolbar/selection-toolbar-render.ts',
    to: 'ui/selection-toolbar-chrome',
    tier: '框架无关原语存量'
  },
  {
    from: 'content/selection-toolbar/selection-toolbar-shadow-styles.ts',
    to: 'ui/selection-toolbar-chrome',
    tier: '框架无关原语存量'
  },
  {
    from: 'content/selection-toolbar/selection-toolbar-utils.ts',
    to: 'infrastructure/browser/selection-context-page',
    tier: '随改动收敛'
  },
  {
    from: 'content/selection-toolbar/selection-toolbar-utils.ts',
    to: 'ui/color-mode/apply-accent-preference',
    tier: '框架无关原语存量'
  },
  {
    from: 'content/selection-toolbar/selection-toolbar-utils.ts',
    to: 'ui/color-mode/apply-color-scheme',
    tier: '框架无关原语存量'
  },
  {
    from: 'content/selection-toolbar/selection-toolbar-utils.ts',
    to: 'ui/icons/icon-paths',
    tier: '框架无关原语存量'
  },
  {
    from: 'content/selection-toolbar/voice-feedback-banner.ts',
    to: 'ui/color-mode/apply-accent-preference',
    tier: '框架无关原语存量'
  },
  {
    from: 'content/selection-toolbar/voice-feedback-banner.ts',
    to: 'ui/color-mode/apply-color-scheme',
    tier: '框架无关原语存量'
  },
  {
    from: 'pages/detail/Detail.vue',
    to: 'infrastructure/browser/active-tab-reader',
    tier: '随改动收敛'
  },
  {
    from: 'pages/detail/Detail.vue',
    to: 'infrastructure/browser/extension-pages',
    tier: '随改动收敛'
  },
  {
    from: 'pages/detail/Detail.vue',
    to: 'infrastructure/storage/detail-delete-notice-storage',
    tier: '随改动收敛'
  },
  {
    from: 'pages/detail/excerpt-markdown/ExcerptRemoteImage.vue',
    to: 'application/memory/load-excerpt-media-display',
    tier: '随改动收敛',
    typeOnly: true
  },
  {
    from: 'pages/detail/excerpt-markdown/ExcerptRemoteImagePlaceholder.vue',
    to: 'application/memory/load-excerpt-media-display',
    tier: '随改动收敛',
    typeOnly: true
  },
  {
    from: 'pages/detail/excerpt-markdown/excerpt-media-failure-copy.ts',
    to: 'application/memory/load-excerpt-media-display',
    tier: '随改动收敛',
    typeOnly: true
  },
  {
    from: 'pages/detail/excerpt-markdown/excerpt-media-session.ts',
    to: 'application/memory/load-excerpt-media-display',
    tier: '随改动收敛'
  },
  {
    from: 'pages/getting-started/GettingStarted.vue',
    to: 'infrastructure/browser/side-panel',
    tier: '随改动收敛'
  },
  {
    from: 'pages/getting-started/GettingStarted.vue',
    to: 'infrastructure/storage/bookmark-import-decision-storage',
    tier: '随改动收敛'
  },
  {
    from: 'pages/getting-started/GettingStarted.vue',
    to: 'infrastructure/storage/first-recall-onboarding-storage',
    tier: '随改动收敛'
  },
  {
    from: 'pages/getting-started/GettingStarted.vue',
    to: 'infrastructure/storage/install-onboarding-storage',
    tier: '随改动收敛'
  },
  {
    from: 'pages/getting-started/GettingStartedBookmarksPanel.vue',
    to: 'infrastructure/browser/side-panel',
    tier: '随改动收敛'
  },
  {
    from: 'pages/getting-started/GettingStartedBookmarksPanel.vue',
    to: 'infrastructure/settings/user-settings-service',
    tier: '随改动收敛'
  },
  {
    from: 'pages/getting-started/GettingStartedBookmarksPanel.vue',
    to: 'infrastructure/storage/first-recall-onboarding-storage',
    tier: '随改动收敛'
  },
  {
    from: 'pages/getting-started/GettingStartedBookmarksPanel.vue',
    to: 'infrastructure/storage/install-onboarding-storage',
    tier: '随改动收敛'
  },
  {
    from: 'pages/getting-started/GettingStartedExcerptsPanel.vue',
    to: 'infrastructure/browser/side-panel',
    tier: '随改动收敛'
  },
  {
    from: 'pages/getting-started/GettingStartedExcerptsPanel.vue',
    to: 'infrastructure/storage/first-recall-onboarding-storage',
    tier: '随改动收敛'
  },
  {
    from: 'pages/getting-started/GettingStartedExcerptsPanel.vue',
    to: 'infrastructure/storage/install-onboarding-storage',
    tier: '随改动收敛'
  },
  {
    from: 'pages/getting-started/getting-started-progress.ts',
    to: 'infrastructure/storage/first-recall-onboarding-storage',
    tier: '随改动收敛'
  },
  {
    from: 'pages/getting-started/main.ts',
    to: 'content/selection-toolbar/main',
    tier: '随改动收敛'
  },
  {
    from: 'pages/getting-started/use-getting-started-in-page-recall.ts',
    to: 'infrastructure/storage/first-recall-onboarding-storage',
    tier: '随改动收敛'
  },
  {
    from: 'pages/review/ReviewPage.vue',
    to: 'infrastructure/browser/extension-pages',
    tier: '随改动收敛'
  },
  {
    from: 'pages/settings/SettingsPersonalizationPanel.vue',
    to: 'infrastructure/browser/clipboard-and-download',
    tier: '随改动收敛'
  },
  {
    from: 'pages/settings/SettingsPersonalizationPanel.vue',
    to: 'infrastructure/browser/extension-tab',
    tier: '随改动收敛'
  },
  {
    from: 'pages/settings/use-settings-page-data.ts',
    to: 'application/capture/assemble-local-memory-export',
    tier: '随改动收敛'
  },
  {
    from: 'pages/settings/use-settings-page-data.ts',
    to: 'application/capture/import-local-memory-service',
    tier: '随改动收敛'
  },
  {
    from: 'pages/settings/use-settings-page-data.ts',
    to: 'application/capture/import-sign-out-preservation-zip',
    tier: '随改动收敛'
  },
  {
    from: 'pages/settings/use-settings-page-data.ts',
    to: 'infrastructure/browser/download-local-memory-envelope',
    tier: '随改动收敛'
  },
  {
    from: 'pages/settings/use-settings-page-lifecycle.ts',
    to: 'infrastructure/auth/watch-auth-session-storage',
    tier: '随改动收敛'
  },
  {
    from: 'pages/settings/use-settings-page-lifecycle.ts',
    to: 'infrastructure/data-service/page-snapshot-reader',
    tier: '随改动收敛'
  },
  {
    from: 'pages/settings/use-settings-page-lifecycle.ts',
    to: 'infrastructure/data-service/watch-preferred-name-storage',
    tier: '随改动收敛'
  },
  {
    from: 'pages/settings/use-settings-page-lifecycle.ts',
    to: 'infrastructure/identity/device-session-service',
    tier: '随改动收敛'
  },
  {
    from: 'pages/settings/use-settings-page-lifecycle.ts',
    to: 'infrastructure/identity/privacy-prefs-service',
    tier: '随改动收敛'
  },
  {
    from: 'pages/settings/use-settings-page-lifecycle.ts',
    to: 'infrastructure/identity/sync-prefs-service',
    tier: '随改动收敛'
  },
  {
    from: 'pages/settings/use-settings-page-lifecycle.ts',
    to: 'infrastructure/identity/sync-runtime-service',
    tier: '随改动收敛'
  },
  {
    from: 'pages/settings/use-settings-page-lifecycle.ts',
    to: 'infrastructure/identity/trial-token-session-service',
    tier: '随改动收敛'
  },
  {
    from: 'pages/settings/use-settings-page-lifecycle.ts',
    to: 'infrastructure/settings/user-settings-service',
    tier: '随改动收敛'
  },
  {
    from: 'pages/settings/use-settings-page-lifecycle.ts',
    to: 'infrastructure/storage/memory-vault-revision-key',
    tier: '随改动收敛'
  },
  {
    from: 'pages/settings/use-settings-page-quota.ts',
    to: 'infrastructure/browser/browser-online',
    tier: '随改动收敛'
  },
  {
    from: 'pages/settings/use-settings-page-sign-out.ts',
    to: 'application/capture/assemble-sign-out-preservation-export',
    tier: '随改动收敛'
  },
  {
    from: 'pages/settings/use-settings-page-sign-out.ts',
    to: 'infrastructure/browser/save-binary-file',
    tier: '随改动收敛'
  },
  {
    from: 'pages/settings/use-settings-page-state-b.ts',
    to: 'infrastructure/browser/website-page',
    tier: '随改动收敛'
  },
  {
    from: 'pages/settings/use-settings-page-sync-actions.ts',
    to: 'infrastructure/browser/browser-online',
    tier: '随改动收敛'
  },
  {
    from: 'pages/settings/use-settings-page-sync-actions.ts',
    to: 'infrastructure/identity/sync-runtime-service',
    tier: '随改动收敛'
  },
  {
    from: 'pages/settings/use-settings-page-sync-status.ts',
    to: 'infrastructure/auth/auth-validation-timestamp',
    tier: '随改动收敛'
  },
  {
    from: 'pages/settings/use-settings-page-wire-prefs.ts',
    to: 'infrastructure/storage/content-extract-owner-scan-status-storage',
    tier: '随改动收敛'
  },
  {
    from: 'pages/shared/LoginMigrationDialog.vue',
    to: 'application/identity/login-migration',
    tier: '随改动收敛',
    typeOnly: true
  },
  {
    from: 'pages/shared/bootstrap-extension-ui.ts',
    to: 'infrastructure/storage/nlg-gate-metrics-storage',
    tier: '随改动收敛'
  },
  {
    from: 'pages/shared/use-empty-vault-cloud-sync-surface.ts',
    to: 'infrastructure/identity/sync-runtime-service',
    tier: '随改动收敛'
  },
  {
    from: 'pages/shared/use-login-migration-dialog.ts',
    to: 'application/capture/assemble-local-memory-export',
    tier: '随改动收敛'
  },
  {
    from: 'pages/shared/use-login-migration-dialog.ts',
    to: 'application/identity/login-migration',
    tier: '随改动收敛',
    typeOnly: true
  },
  {
    from: 'pages/shared/use-login-migration-dialog.ts',
    to: 'infrastructure/browser/download-local-memory-envelope',
    tier: '随改动收敛'
  },
  {
    from: 'pages/shared/use-memory-cloud-sync-context.ts',
    to: 'infrastructure/identity/sync-runtime-service',
    tier: '随改动收敛'
  },
  {
    from: 'pages/sidepanel/RecallCardHoverPreview.vue',
    to: 'infrastructure/browser/active-tab-reader',
    tier: '随改动收敛'
  },
  {
    from: 'pages/sidepanel/RecallCardHoverPreview.vue',
    to: 'infrastructure/browser/chrome-favicon',
    tier: '随改动收敛'
  },
  {
    from: 'pages/sidepanel/RecallResultCard.vue',
    to: 'infrastructure/browser/active-tab-reader',
    tier: '随改动收敛'
  },
  {
    from: 'pages/sidepanel/apply-sidepanel-recall-success.ts',
    to: 'infrastructure/analytics/recall-telemetry-recorder',
    tier: '随改动收敛',
    typeOnly: true
  },
  {
    from: 'pages/sidepanel/apply-sidepanel-recall-success.ts',
    to: 'infrastructure/storage/first-recall-onboarding-storage',
    tier: '随改动收敛'
  },
  {
    from: 'pages/sidepanel/bind-sidepanel-page-lifecycle.ts',
    to: 'infrastructure/auth/watch-auth-session-storage',
    tier: '随改动收敛'
  },
  {
    from: 'pages/sidepanel/bind-sidepanel-page-lifecycle.ts',
    to: 'infrastructure/browser/browser-online',
    tier: '随改动收敛'
  },
  {
    from: 'pages/sidepanel/bind-sidepanel-page-lifecycle.ts',
    to: 'infrastructure/browser/subscribe-getting-started-tab-open',
    tier: '随改动收敛'
  },
  {
    from: 'pages/sidepanel/bind-sidepanel-page-lifecycle.ts',
    to: 'infrastructure/data-service/watch-preferred-name-storage',
    tier: '随改动收敛'
  },
  {
    from: 'pages/sidepanel/bind-sidepanel-page-lifecycle.ts',
    to: 'infrastructure/storage/first-recall-onboarding-storage',
    tier: '随改动收敛'
  },
  {
    from: 'pages/sidepanel/components/SidePanelBannerStack.vue',
    to: 'infrastructure/storage/sign-out-remap-notice-storage',
    tier: '随改动收敛',
    typeOnly: true
  },
  {
    from: 'pages/sidepanel/composer/ClueFormattedText.vue',
    to: 'infrastructure/browser/chrome-favicon',
    tier: '随改动收敛'
  },
  {
    from: 'pages/sidepanel/composer/clue-editor-dom.ts',
    to: 'infrastructure/browser/chrome-favicon',
    tier: '随改动收敛'
  },
  {
    from: 'pages/sidepanel/execute-sidepanel-run-recall.ts',
    to: 'infrastructure/analytics/recall-telemetry-recorder',
    tier: '随改动收敛',
    typeOnly: true
  },
  {
    from: 'pages/sidepanel/execute-sidepanel-run-recall.ts',
    to: 'infrastructure/browser/browser-online',
    tier: '随改动收敛'
  },
  {
    from: 'pages/sidepanel/handle-sidepanel-sane-fusion-push.ts',
    to: 'infrastructure/analytics/recall-telemetry-recorder',
    tier: '随改动收敛',
    typeOnly: true
  },
  {
    from: 'pages/sidepanel/recall-outcome-lazy.ts',
    to: 'application/recall/commit-recall-outcome',
    tier: '随改动收敛'
  },
  {
    from: 'pages/sidepanel/recall-outcome-lazy.ts',
    to: 'application/recall/record-open-confirm-outcome',
    tier: '随改动收敛'
  },
  {
    from: 'pages/sidepanel/use-composer-speech-dictation.ts',
    to: 'infrastructure/browser/microphone-permission',
    tier: '随改动收敛'
  },
  {
    from: 'pages/sidepanel/use-composer-speech-dictation.ts',
    to: 'infrastructure/speech/browser-speech-recognition',
    tier: '随改动收敛'
  },
  {
    from: 'pages/sidepanel/use-recall-outcome-session.ts',
    to: 'infrastructure/analytics/recall-telemetry-recorder',
    tier: '随改动收敛',
    typeOnly: true
  },
  {
    from: 'pages/sidepanel/use-recall-result-cards.ts',
    to: 'infrastructure/analytics/recall-telemetry-recorder',
    tier: '随改动收敛',
    typeOnly: true
  },
  {
    from: 'pages/sidepanel/use-recall-result-cards.ts',
    to: 'infrastructure/storage/first-recall-onboarding-storage',
    tier: '随改动收敛'
  },
  {
    from: 'pages/sidepanel/use-sidepanel-cold-start.ts',
    to: 'infrastructure/browser/extension-tab',
    tier: '随改动收敛'
  },
  {
    from: 'pages/sidepanel/use-sidepanel-cold-start.ts',
    to: 'infrastructure/storage/bookmark-import-decision-storage',
    tier: '随改动收敛'
  },
  {
    from: 'pages/sidepanel/use-sidepanel-cold-start.ts',
    to: 'infrastructure/storage/cold-start-post-release-banner-storage',
    tier: '随改动收敛'
  },
  {
    from: 'pages/sidepanel/use-sidepanel-cold-start.ts',
    to: 'infrastructure/storage/first-recall-onboarding-storage',
    tier: '随改动收敛'
  },
  {
    from: 'pages/sidepanel/use-sidepanel-cold-start.ts',
    to: 'infrastructure/storage/greeting-last-shown-storage',
    tier: '随改动收敛'
  },
  {
    from: 'pages/sidepanel/use-sidepanel-cold-start.ts',
    to: 'infrastructure/storage/memory-vault-revision-key',
    tier: '随改动收敛'
  },
  {
    from: 'pages/sidepanel/use-sidepanel-composer.ts',
    to: 'infrastructure/browser/subscribe-active-tab-navigation',
    tier: '随改动收敛'
  },
  {
    from: 'pages/sidepanel/use-sidepanel-identity.ts',
    to: 'application/capture/assemble-local-memory-export',
    tier: '随改动收敛'
  },
  {
    from: 'pages/sidepanel/use-sidepanel-identity.ts',
    to: 'infrastructure/browser/download-local-memory-envelope',
    tier: '随改动收敛'
  },
  {
    from: 'pages/sidepanel/use-sidepanel-identity.ts',
    to: 'infrastructure/data-service/page-snapshot-reader',
    tier: '随改动收敛'
  },
  {
    from: 'pages/sidepanel/use-sidepanel-identity.ts',
    to: 'infrastructure/identity/device-session-service',
    tier: '随改动收敛'
  },
  {
    from: 'pages/sidepanel/use-sidepanel-identity.ts',
    to: 'infrastructure/identity/local-profile-service',
    tier: '随改动收敛'
  },
  {
    from: 'pages/sidepanel/use-sidepanel-identity.ts',
    to: 'infrastructure/storage/sign-out-remap-notice-storage',
    tier: '随改动收敛'
  },
  {
    from: 'pages/sidepanel/use-sidepanel-page.ts',
    to: 'infrastructure/browser/browser-online',
    tier: '随改动收敛'
  },
  {
    from: 'pages/sidepanel/use-sidepanel-recall.ts',
    to: 'infrastructure/analytics/recall-telemetry-recorder',
    tier: '随改动收敛'
  },
  {
    from: 'pages/sidepanel/use-sidepanel-shell-geometry.ts',
    to: 'infrastructure/browser/browser-online',
    tier: '随改动收敛'
  },
  {
    from: 'pages/sidepanel/use-sidepanel-shell-geometry.ts',
    to: 'infrastructure/browser/extension-pages',
    tier: '随改动收敛'
  },
  {
    from: 'pages/sidepanel/use-sidepanel-shell-geometry.ts',
    to: 'infrastructure/storage/sign-out-remap-notice-storage',
    tier: '随改动收敛',
    typeOnly: true
  },
  {
    from: 'pages/sidepanel/use-sidepanel-voice.ts',
    to: 'infrastructure/storage/voice-recall-handoff-storage',
    tier: '随改动收敛'
  },
  {
    from: 'pages/vault/ImportHighlightsModal.vue',
    to: 'infrastructure/browser/extension-tab',
    tier: '随改动收敛'
  },
  {
    from: 'pages/vault/ImportHighlightsModal.vue',
    to: 'infrastructure/browser/open-chrome-bookmark-manager',
    tier: '随改动收敛'
  },
  {
    from: 'pages/vault/Vault.vue',
    to: 'infrastructure/auth/watch-auth-session-storage',
    tier: '随改动收敛'
  },
  {
    from: 'pages/vault/Vault.vue',
    to: 'infrastructure/identity/device-session-service',
    tier: '随改动收敛'
  },
  {
    from: 'pages/vault/Vault.vue',
    to: 'infrastructure/identity/local-profile-service',
    tier: '随改动收敛'
  },
  {
    from: 'pages/vault/Vault.vue',
    to: 'infrastructure/recall/detail-export-client',
    tier: '随改动收敛'
  },
  {
    from: 'pages/vault/Vault.vue',
    to: 'infrastructure/recall/detail-export-selection',
    tier: '随改动收敛'
  },
  {
    from: 'pages/vault/Vault.vue',
    to: 'infrastructure/storage/detail-delete-notice-storage',
    tier: '随改动收敛'
  },
  {
    from: 'pages/vault/Vault.vue',
    to: 'infrastructure/storage/memory-vault-revision-storage',
    tier: '随改动收敛'
  },
  {
    from: 'pages/vault/VaultExcerptMediaRepairBar.vue',
    to: 'infrastructure/storage/excerpt-media-repair-inventory-cache-key',
    tier: '随改动收敛'
  },
  {
    from: 'pages/vault/VaultExcerptMediaRepairBar.vue',
    to: 'infrastructure/storage/excerpt-media-repair-job-key',
    tier: '随改动收敛'
  },
  {
    from: 'pages/vault/VaultExcerptMediaRepairBar.vue',
    to: 'infrastructure/storage/memory-vault-revision-key',
    tier: '随改动收敛'
  },
  {
    from: 'pages/vault/bookmark-vault-tree-expanded.ts',
    to: 'infrastructure/storage/chrome-storage-session',
    tier: '随改动收敛'
  },
  {
    from: 'pages/vault/import-highlights-logic.ts',
    to: 'application/import/import-types',
    tier: '随改动收敛',
    typeOnly: true
  },
  {
    from: 'pages/vault/use-bookmark-og-preview-virtual-list.ts',
    to: 'application/memory/bookmark-og-preview-enqueue-service',
    tier: '随改动收敛'
  },
  {
    from: 'pages/vault/use-bookmark-og-preview-virtual-list.ts',
    to: 'application/memory/load-bookmark-og-preview-display',
    tier: '随改动收敛'
  },
  {
    from: 'pages/vault/use-import-highlights.ts',
    to: 'application/import/commit-local-memory-envelope-import',
    tier: '随改动收敛'
  },
  {
    from: 'pages/vault/use-import-highlights.ts',
    to: 'application/import/import-commit',
    tier: '随改动收敛'
  },
  {
    from: 'pages/vault/use-import-highlights.ts',
    to: 'application/import/import-preview',
    tier: '随改动收敛'
  },
  {
    from: 'pages/vault/use-import-highlights.ts',
    to: 'application/import/import-types',
    tier: '随改动收敛',
    typeOnly: true
  },
  {
    from: 'pages/vault/use-import-highlights.ts',
    to: 'application/import/import-undo',
    tier: '随改动收敛'
  },
  {
    from: 'pages/vault/use-import-highlights.ts',
    to: 'application/import/preview-local-memory-envelope',
    tier: '随改动收敛'
  },
  {
    from: 'pages/vault/vault-auto-extract-index.ts',
    to: 'infrastructure/indexeddb/page-preview-types',
    tier: '随改动收敛'
  },
  { from: 'styles/extension-ui.css', to: 'ui/dual-state-toggle', tier: '随改动收敛' },
  { from: 'styles/extension-ui.css', to: 'ui/list-selection', tier: '随改动收敛' },
  {
    from: 'ui/AppPageHeader.vue',
    to: 'infrastructure/auth/watch-auth-session-storage',
    tier: 'ui原语存量'
  },
  {
    from: 'ui/AppPageHeader.vue',
    to: 'infrastructure/browser/extension-pages',
    tier: 'ui原语存量'
  },
  { from: 'ui/AppPageHeader.vue', to: 'infrastructure/browser/website-page', tier: 'ui原语存量' },
  {
    from: 'ui/AppPageHeader.vue',
    to: 'infrastructure/data-service/use-resource',
    tier: 'ui原语存量'
  },
  {
    from: 'ui/AppVaultItemFavicon.vue',
    to: 'infrastructure/browser/chrome-favicon',
    tier: 'ui原语存量'
  },
  {
    from: 'ui/color-mode/install-extension-color-mode.ts',
    to: 'infrastructure/settings/user-settings-service',
    tier: 'ui原语存量'
  },
  {
    from: 'ui/ImportUnboxRitual.vue',
    to: 'application/import/import-types',
    tier: '随改动收敛',
    typeOnly: true
  },
  {
    from: 'ui/ImportUnboxRitual.vue',
    to: 'infrastructure/identity/device-session-service',
    tier: '随改动收敛'
  },
  {
    from: 'ui/use-bookmark-og-preview-card.ts',
    to: 'application/memory/bookmark-og-preview-enqueue-service',
    tier: 'ui原语存量'
  },
  {
    from: 'ui/use-bookmark-og-preview-card.ts',
    to: 'application/memory/load-bookmark-og-preview-display',
    tier: 'ui原语存量'
  },
  {
    from: 'ui/use-export-parcel-ritual.ts',
    to: 'infrastructure/browser/clipboard-and-download',
    tier: '随改动收敛'
  },
  {
    from: 'ui/use-import-unbox-ritual.ts',
    to: 'application/import/import-types',
    tier: '随改动收敛',
    typeOnly: true
  }
]

/** ui → infrastructure/messaging：禁止，仅存量例外精确锁定。 */
const UI_MESSAGING_EDGE_ALLOWLIST: readonly PreciseEdgeAllow[] = []

/** offscreen 薄适配边（browser / speech）。 */
const OFFSCREEN_THIN_EDGE_ALLOWLIST: readonly PreciseEdgeAllow[] = [
  {
    from: 'offscreen/run-speech-dictation.ts',
    to: 'infrastructure/browser/microphone-permission',
    tier: '随改动收敛'
  },
  {
    from: 'offscreen/run-speech-dictation.ts',
    to: 'infrastructure/speech/browser-speech-recognition',
    tier: '随改动收敛'
  }
]

/**
 * 生产 → dev 合法模式白名单（须含 import.meta.env.DEV 守卫文本）。
 * SW：静态 import + vite prodDevStubs；页面：DEV 守卫 + 动态 import()。
 */
const DEV_EDGE_ALLOWLIST: readonly PreciseEdgeAllow[] = []

/** 横切子层 i18n/logging 对外依赖存量（仅可依赖 core 与彼此；其余精确锁定）。 */
const CROSS_CUTTING_OUTBOUND_ALLOWLIST: readonly PreciseEdgeAllow[] = []

/** 动态 import() 非常量 / require() 生产存量（现无；占位防漏）。 */
const DYNAMIC_NONCONST_ALLOWLIST: readonly string[] = []
const REQUIRE_ALLOWLIST: readonly string[] = []

/**
 * core 纯度：宿主 / DOM / 网络间接访问存量（文件 + 模式）。
 * command-display：typeof navigator 防护，非运行时依赖。
 */
const CORE_PURITY_ALLOWLIST: readonly {
  file: string
  /** 对照原文（未剥字面量） */
  pattern: RegExp
  reason: string
}[] = [
  {
    file: 'core/commands/command-display.ts',
    pattern: /typeof\s+navigator\s*!==\s*['"]undefined['"]\s*\?\s*navigator\.userAgent/,
    reason: '快捷键展示用 UA 探测；typeof 防护，非硬依赖宿主'
  }
]

type LogicalLayer =
  | 'core'
  | 'application'
  | 'infrastructure'
  | 'infrastructure/messaging'
  | 'infrastructure/i18n'
  | 'infrastructure/logging'
  | 'infrastructure/debug'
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
  typeOnly: boolean
  kind: 'static' | 'dynamic' | 'css'
}

type Edge = {
  from: string
  fromLayer: LogicalLayer
  to: string
  toLayer: LogicalLayer
  line: number
  importPath: string
  typeOnly: boolean
}

function toPosix(p: string): string {
  return p.split(sep).join('/')
}

function resolveLogicalLayer(relPosix: string): LogicalLayer {
  if (relPosix === 'ui' || relPosix.startsWith(LAYER_MAP.uiPathPrefix)) {
    return 'ui'
  }
  for (const prefix of LAYER_MAP.crossCuttingPrefixes) {
    const layer = prefix.slice(0, -1)
    if (relPosix === layer || relPosix.startsWith(prefix)) {
      return layer
    }
  }
  const top = relPosix.split('/')[0] ?? ''
  if (top === 'infrastructure') return 'infrastructure'
  return top
}

function sameLayerFamily(a: LogicalLayer, b: LogicalLayer): boolean {
  if (a === b) return true
  const infra = new Set(['infrastructure', ...CROSS_CUTTING_LAYERS])
  return infra.has(a) && infra.has(b)
}

function isMatrixAllowed(src: LogicalLayer, tgt: LogicalLayer): boolean {
  if (sameLayerFamily(src, tgt)) return true
  if (tgt === 'dev') return false
  const allow: Record<string, ReadonlySet<string>> = {
    core: new Set(['core']),
    application: new Set([
      'core',
      'infrastructure',
      'infrastructure/messaging',
      'infrastructure/i18n',
      'infrastructure/logging',
      'infrastructure/debug'
    ]),
    infrastructure: new Set(['core']),
    'infrastructure/messaging': new Set(['core', 'infrastructure/i18n', 'infrastructure/logging']),
    'infrastructure/i18n': new Set(['core', 'infrastructure/logging']),
    'infrastructure/logging': new Set(['core', 'infrastructure/i18n']),
    'infrastructure/debug': new Set([
      'core',
      'infrastructure',
      'infrastructure/messaging',
      'infrastructure/i18n',
      'infrastructure/logging'
    ]),
    ui: new Set(['core', 'styles', 'infrastructure/i18n', 'infrastructure/logging']),
    background: new Set([
      'application',
      'core',
      'infrastructure',
      'infrastructure/messaging',
      'infrastructure/i18n',
      'infrastructure/logging',
      'infrastructure/debug'
    ]),
    pages: new Set([
      'ui',
      'styles',
      'core',
      'infrastructure/messaging',
      'infrastructure/i18n',
      'infrastructure/logging',
      'infrastructure/debug'
    ]),
    content: new Set([
      'core',
      'styles',
      'infrastructure/messaging',
      'infrastructure/i18n',
      'infrastructure/logging',
      'infrastructure/debug'
    ]),
    offscreen: new Set([
      'core',
      'infrastructure/i18n',
      'infrastructure/logging',
      'infrastructure/debug'
    ]),
    styles: new Set()
  }
  const set = allow[src]
  if (!set) return true
  return set.has(tgt)
}

/**
 * 先保护字符串字面量，再剥注释，避免注释/字符串假阳性。
 * 块注释替换保留换行数，保证失败信息 file:line 准确。
 */
function stripComments(source: string): string {
  const placeholders: string[] = []
  const protect = (m: string): string => {
    placeholders.push(m)
    return `__STR${placeholders.length - 1}__`
  }
  let s = source.replace(
    /'(?:\\.|[^'\\])*'|"(?:\\.|[^"\\])*"|`(?:\\.|[^`\\]|\$\{[^}]*\})*`/g,
    protect
  )
  s = s.replace(/\/\*[\s\S]*?\*\//g, block => {
    const newlines = block.split('\n').length - 1
    return newlines > 0 ? '\n'.repeat(newlines) : ''
  })
  s = s.replace(/(^|[^:])\/\/.*$/gm, '$1')
  for (let i = 0; i < placeholders.length; i++) {
    s = s.replace(`__STR${i}__`, placeholders[i]!)
  }
  return s
}

function extractVueScriptAndStyle(source: string): string {
  const parts: string[] = []
  for (const re of [
    /<script\b[^>]*>([\s\S]*?)<\/script>/gi,
    /<style\b[^>]*>([\s\S]*?)<\/style>/gi
  ]) {
    for (const m of source.matchAll(re)) {
      parts.push(m[1] ?? '')
    }
  }
  return parts.join('\n')
}

/** 去掉字符串 / 模板字面量（保留插值），供 core 纯度扫描。 */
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

function stripAssetQuery(importPath: string): string {
  const q = importPath.indexOf('?')
  return q === -1 ? importPath : importPath.slice(0, q)
}

function extractImportPaths(source: string): ImportHit[] {
  const code = stripComments(source)
  const hits: ImportHit[] = []
  const seen = new Set<string>()
  const lineAt = (idx: number): number => code.slice(0, idx).split('\n').length

  type Pat = { re: RegExp; typeOnly: boolean; kind: ImportHit['kind'] }
  const patterns: Pat[] = [
    { re: /\bimport\s*['"]([^'"]+)['"]/g, typeOnly: false, kind: 'static' },
    {
      re: /\bimport\s+type\s+(?:\{[^}]*\}|\*\s+as\s+\w+|\w+)(?:\s*,\s*(?:\{[^}]*\}|\*\s+as\s+\w+|\w+))?\s+from\s*['"]([^'"]+)['"]/g,
      typeOnly: true,
      kind: 'static'
    },
    {
      re: /\bimport\s+(?:\{[^}]*\}|\*\s+as\s+\w+|\w+)(?:\s*,\s*(?:\{[^}]*\}|\*\s+as\s+\w+|\w+))?\s+from\s*['"]([^'"]+)['"]/g,
      typeOnly: false,
      kind: 'static'
    },
    {
      re: /\bexport\s+type\s+(?:\{[^}]*\}|\*(?:\s+as\s+\w+)?)\s+from\s*['"]([^'"]+)['"]/g,
      typeOnly: true,
      kind: 'static'
    },
    {
      re: /\bexport\s+(?:\{[^}]*\}|\*(?:\s+as\s+\w+)?)\s+from\s*['"]([^'"]+)['"]/g,
      typeOnly: false,
      kind: 'static'
    },
    { re: /\bimport\s*\(\s*['"]([^'"]+)['"]\s*\)/g, typeOnly: false, kind: 'dynamic' },
    { re: /\btypeof\s+import\s*\(\s*['"]([^'"]+)['"]\s*\)/g, typeOnly: true, kind: 'dynamic' },
    { re: /(?::|=)\s*import\s*\(\s*['"]([^'"]+)['"]\s*\)/g, typeOnly: true, kind: 'dynamic' },
    { re: /@import\s+(?:url\()?['"]([^'"]+)['"]/g, typeOnly: false, kind: 'css' }
  ]

  for (const { re, typeOnly, kind } of patterns) {
    for (const m of code.matchAll(re)) {
      const idx = m.index ?? 0
      const importPath = m[1]
      if (!importPath) continue
      const key = `${idx}|${importPath}`
      if (seen.has(key)) continue
      seen.add(key)
      hits.push({ path: importPath, line: lineAt(idx), typeOnly, kind })
    }
  }
  return hits
}

function resolveImportToSrcRel(fromRel: string, importPath: string): string | null {
  const cleaned = stripAssetQuery(importPath)
  if (cleaned.startsWith('@/')) {
    return cleaned.slice(2).replace(/\.(ts|tsx|vue|js|mjs|cjs|mts|css)$/, '')
  }
  if (cleaned.startsWith('.')) {
    const abs = resolve(SRC_ROOT, dirname(fromRel), cleaned)
    const rel = toPosix(relative(SRC_ROOT, abs))
    if (rel.startsWith('..')) return null
    return rel.replace(/\.(ts|tsx|vue|js|mjs|cjs|mts|css)$/, '')
  }
  return null
}

const PROD_EXTS = new Set(['.ts', '.tsx', '.vue', '.js', '.mjs', '.mts', '.css'])

function walkProductionFiles(): Array<{ abs: string; rel: string }> {
  const out: Array<{ abs: string; rel: string }> = []
  function walk(dir: string): void {
    for (const name of readdirSync(dir)) {
      const abs = join(dir, name)
      const st = statSync(abs)
      if (st.isDirectory()) {
        if (name === 'fixtures' || name === 'fixture') continue
        walk(abs)
        continue
      }
      const lower = name.toLowerCase()
      const ext = lower.includes('.') ? `.${lower.split('.').pop()}` : ''
      if (!PROD_EXTS.has(ext)) continue
      if (lower.endsWith('.d.ts')) continue
      if (lower.includes('.test.') || lower.includes('.spec.')) continue
      if (lower.includes('.fixture.')) continue
      if (lower.endsWith('.gen.ts') || lower.endsWith('.gen.tsx') || lower.endsWith('.gen.js')) {
        continue
      }
      const rel = toPosix(relative(SRC_ROOT, abs))
      if (rel.startsWith('tests/')) continue
      out.push({ abs, rel })
    }
  }
  walk(SRC_ROOT)
  return out
}

function formatEdge(e: Edge): string {
  return `${e.from}:${e.line} -> ${e.to} (${e.importPath}${e.typeOnly ? ', typeOnly' : ''})`
}

/** 精确边键：含 typeOnly，避免 type 边吞掉同路径 runtime 边。 */
function edgeKey(from: string, to: string, typeOnly: boolean): string {
  return `${from}\t${to}\t${typeOnly ? 'type' : 'runtime'}`
}

/** 动态 import() 参数是否为单个单/双引号字符串字面量（模板字符串不算常量）。 */
function isSingleQuotedStringLiteral(arg: string): boolean {
  const t = arg.trim()
  return /^'(?:\\.|[^'\\])*'$/.test(t) || /^"(?:\\.|[^"\\])*"$/.test(t)
}

/** 从 `import(` 后取平衡括号内参数（支持嵌套）。 */
function readImportCallArg(
  code: string,
  openParenIdx: number
): { arg: string; end: number } | null {
  let i = openParenIdx + 1
  let depth = 1
  const start = i
  while (i < code.length && depth > 0) {
    const ch = code[i]
    if (ch === "'" || ch === '"' || ch === '`') {
      const quote = ch
      i++
      while (i < code.length) {
        if (code[i] === '\\') {
          i += 2
          continue
        }
        if (code[i] === quote) {
          i++
          break
        }
        i++
      }
      continue
    }
    if (ch === '(') depth++
    else if (ch === ')') depth--
    if (depth > 0) i++
    else break
  }
  if (depth !== 0) return null
  return { arg: code.slice(start, i).trim(), end: i }
}

function scanAll(): {
  matrix: Edge[]
  uiMessaging: Edge[]
  offscreenThin: Edge[]
  devEdges: Edge[]
  crossOutbound: Edge[]
  dynamicNonConst: string[]
  requires: string[]
  probeImports: string[]
} {
  const matrix: Edge[] = []
  const uiMessaging: Edge[] = []
  const offscreenThin: Edge[] = []
  const devEdges: Edge[] = []
  const crossOutbound: Edge[] = []
  const dynamicNonConst: string[] = []
  const requires: string[] = []
  const probeImports: string[] = []
  const seenMatrix = new Set<string>()

  for (const { abs, rel } of walkProductionFiles()) {
    const top = rel.split('/')[0] ?? ''
    if (!KNOWN_TOPS.has(top)) continue
    const srcLayer = resolveLogicalLayer(rel)
    // debug 横切与历史 `dev/` 同口径：探针实现可依赖 @yiveno/probe；边只计「生产层 → debug」
    if (srcLayer === 'dev' || srcLayer === 'tests' || srcLayer === 'infrastructure/debug') {
      continue
    }

    let source = readFileSync(abs, 'utf8')
    if (rel.endsWith('.vue')) {
      source = extractVueScriptAndStyle(source)
      if (!source) continue
    }

    const codeForDyn = stripComments(source)
    const lineAt = (idx: number): number => codeForDyn.slice(0, idx).split('\n').length

    for (const m of codeForDyn.matchAll(/\brequire\s*\(/g)) {
      const hit = `${rel}:${lineAt(m.index ?? 0)}`
      if (!(REQUIRE_ALLOWLIST as readonly string[]).includes(hit)) {
        requires.push(hit)
      }
    }

    for (const m of codeForDyn.matchAll(/\bimport\s*\(/g)) {
      const idx = m.index ?? 0
      const before = codeForDyn.slice(Math.max(0, idx - 10), idx)
      if (/\btypeof\s*$/.test(before)) continue
      const openParen = idx + m[0].length - 1
      const parsed = readImportCallArg(codeForDyn, openParen)
      if (!parsed) continue
      // 仅单个 '...' / "..." 算常量计边；模板字符串 / 拼接 / 变量 / 表达式一律红
      if (isSingleQuotedStringLiteral(parsed.arg)) continue
      const hit = `${rel}:${lineAt(idx)} ${parsed.arg.slice(0, 80).replace(/\s+/g, ' ')}`
      const allowKey = `${rel}:${lineAt(idx)}`
      if (!(DYNAMIC_NONCONST_ALLOWLIST as readonly string[]).includes(allowKey)) {
        dynamicNonConst.push(hit)
      }
    }

    for (const hit of extractImportPaths(source)) {
      if (hit.path.startsWith('@yiveno/probe')) {
        probeImports.push(`${rel}:${hit.line} ${hit.path}`)
        continue
      }

      const resolved = resolveImportToSrcRel(rel, hit.path)
      if (resolved == null) continue
      const tgtTop = resolved.split('/')[0] ?? ''
      if (!KNOWN_TOPS.has(tgtTop)) continue
      const tgtFine = resolveLogicalLayer(resolved)

      // i18n/logging 自身只可依赖 core 与彼此：对外（含 messaging）强制进 crossOutbound，
      // 禁止靠 sameLayerFamily 与 messaging 同族静默放行。
      if (srcLayer === 'infrastructure/i18n' || srcLayer === 'infrastructure/logging') {
        const selfOrPeer =
          resolved.startsWith('core/') ||
          resolved.startsWith('infrastructure/i18n/') ||
          resolved.startsWith('infrastructure/logging/')
        if (!selfOrPeer && resolved.split('/')[0] === 'infrastructure') {
          crossOutbound.push({
            from: rel,
            fromLayer: srcLayer,
            to: resolved,
            toLayer: tgtFine,
            line: hit.line,
            importPath: hit.path,
            typeOnly: hit.typeOnly
          })
          continue
        }
      }

      if (sameLayerFamily(srcLayer, tgtFine)) continue

      if (srcLayer === 'ui' && tgtFine === 'infrastructure/messaging') {
        uiMessaging.push({
          from: rel,
          fromLayer: srcLayer,
          to: resolved,
          toLayer: tgtFine,
          line: hit.line,
          importPath: hit.path,
          typeOnly: hit.typeOnly
        })
        continue
      }

      if (
        srcLayer === 'offscreen' &&
        (resolved.startsWith('infrastructure/browser/') ||
          resolved.startsWith('infrastructure/speech/'))
      ) {
        offscreenThin.push({
          from: rel,
          fromLayer: srcLayer,
          to: resolved,
          toLayer: tgtFine,
          line: hit.line,
          importPath: hit.path,
          typeOnly: hit.typeOnly
        })
        continue
      }

      if (tgtFine === 'dev') {
        devEdges.push({
          from: rel,
          fromLayer: srcLayer,
          to: resolved,
          toLayer: tgtFine,
          line: hit.line,
          importPath: hit.path,
          typeOnly: hit.typeOnly
        })
        continue
      }

      if (isMatrixAllowed(srcLayer, tgtFine)) continue

      const key = edgeKey(rel, resolved, hit.typeOnly)
      if (seenMatrix.has(key)) continue
      seenMatrix.add(key)

      matrix.push({
        from: rel,
        fromLayer: srcLayer,
        to: resolved,
        toLayer: tgtFine,
        line: hit.line,
        importPath: hit.path,
        typeOnly: hit.typeOnly
      })
    }
  }

  return {
    matrix,
    uiMessaging,
    offscreenThin,
    devEdges,
    crossOutbound,
    dynamicNonConst,
    requires,
    probeImports
  }
}

function diffPreciseAllow(
  actual: Edge[],
  allow: readonly PreciseEdgeAllow[],
  label: string
): string[] {
  const actualMap = new Map<string, Edge>()
  for (const e of actual) {
    actualMap.set(edgeKey(e.from, e.to, e.typeOnly), e)
  }
  const expectedMap = new Map(allow.map(r => [edgeKey(r.from, r.to, Boolean(r.typeOnly)), r]))
  const problems: string[] = []
  for (const [key, e] of actualMap) {
    const exp = expectedMap.get(key)
    if (!exp) {
      problems.push(`新增 ${label}: ${formatEdge(e)}`)
      continue
    }
    if (Boolean(exp.typeOnly) !== e.typeOnly) {
      problems.push(
        `typeOnly 漂移 ${label}: ${e.from} -> ${e.to} 期望 typeOnly=${Boolean(exp.typeOnly)} 实际=${e.typeOnly}`
      )
    }
  }
  for (const [, exp] of expectedMap) {
    const key = edgeKey(exp.from, exp.to, Boolean(exp.typeOnly))
    if (!actualMap.has(key)) {
      problems.push(
        `allowlist 残留（已无此边） ${label}: ${exp.from} -> ${exp.to}${exp.typeOnly ? ' (typeOnly)' : ''} [${exp.tier}]`
      )
    }
  }
  return problems
}

describe('extension 层依赖宪法契约', () => {
  const scanned = scanAll()

  it('矩阵违规与精确 allowlist 逐边相等（只许减少）', () => {
    const problems = diffPreciseAllow(scanned.matrix, MATRIX_EDGE_ALLOWLIST, '矩阵')
    expect(
      problems,
      ['层依赖矩阵漂移:', ...problems, `合计实际=${scanned.matrix.length}`].join('\n')
    ).toEqual([])
    expect(scanned.matrix.length).toBe(MATRIX_EDGE_ALLOWLIST.length)
  })

  it('特殊边：ui→messaging / offscreen 薄适配 / DEV 白名单 / 横切对外', () => {
    const problems = [
      ...diffPreciseAllow(scanned.uiMessaging, UI_MESSAGING_EDGE_ALLOWLIST, 'ui→messaging'),
      ...diffPreciseAllow(scanned.offscreenThin, OFFSCREEN_THIN_EDGE_ALLOWLIST, 'offscreen薄适配'),
      ...diffPreciseAllow(scanned.devEdges, DEV_EDGE_ALLOWLIST, 'DEV'),
      ...diffPreciseAllow(scanned.crossOutbound, CROSS_CUTTING_OUTBOUND_ALLOWLIST, '横切对外')
    ]

    for (const row of DEV_EDGE_ALLOWLIST) {
      const abs = join(SRC_ROOT, row.from)
      const text = readFileSync(abs, 'utf8')
      expect(text, `DEV 白名单文件须含 import.meta.env.DEV: ${row.from}`).toContain(
        'import.meta.env.DEV'
      )
    }

    expect(problems, ['特殊边漂移:', ...problems].join('\n')).toEqual([])
  })

  it('动态 import() 非常量参数与 require() 生产禁止；禁 @yiveno/probe*', () => {
    expect(
      [...scanned.dynamicNonConst, ...scanned.requires, ...scanned.probeImports],
      [
        '动态/require/probe 漂移:',
        ...scanned.dynamicNonConst,
        ...scanned.requires,
        ...scanned.probeImports
      ].join('\n')
    ).toEqual([])
  })

  it('infrastructure/messaging 禁止 re-export 非 core/非 messaging 符号', () => {
    const hits: string[] = []
    for (const { abs, rel } of walkProductionFiles()) {
      if (!rel.startsWith('infrastructure/messaging/')) continue
      if (!rel.endsWith('.ts') && !rel.endsWith('.tsx') && !rel.endsWith('.js')) continue
      const code = stripComments(readFileSync(abs, 'utf8'))
      const re =
        /\bexport\s+(?:type\s+)?(?:\{[^}]*\}|\*(?:\s+as\s+\w+)?)\s+from\s*['"]([^'"]+)['"]/g
      for (const m of code.matchAll(re)) {
        const raw = m[1] ?? ''
        const resolved = resolveImportToSrcRel(rel, raw)
        const line = code.slice(0, m.index ?? 0).split('\n').length
        if (resolved == null) {
          hits.push(`${rel}:${line} re-export '${raw}'`)
          continue
        }
        if (resolved.startsWith('core/') || resolved.startsWith('infrastructure/messaging/')) {
          continue
        }
        hits.push(`${rel}:${line} re-export '${raw}' -> ${resolved}`)
      }
    }
    expect(hits, ['messaging re-export 漂移:', ...hits].join('\n')).toEqual([])
  })

  it('core 纯度：禁宿主/DOM/间接 chrome·fetch；vue/IDB；存量精确 allowlist', () => {
    const forbiddenRes: { name: string; re: RegExp }[] = [
      { name: 'chrome.', re: /\bchrome\./g },
      { name: 'globalThis.chrome', re: /\bglobalThis\.chrome\b/g },
      { name: 'chrome[', re: /\bchrome\s*\[/g },
      { name: 'indexedDB', re: /\bindexedDB\b/g },
      { name: 'window', re: /\bwindow\b/g },
      { name: 'document', re: /\bdocument\b/g },
      { name: 'localStorage', re: /\blocalStorage\b/g },
      { name: 'sessionStorage', re: /\bsessionStorage\b/g },
      { name: 'navigator', re: /\bnavigator\b/g },
      { name: 'location', re: /\blocation\b/g },
      { name: 'HTMLElement', re: /\bHTMLElement\b/g },
      { name: 'XMLHttpRequest', re: /\bXMLHttpRequest\b/g },
      { name: 'WebSocket', re: /\bWebSocket\b/g },
      { name: 'EventSource', re: /\bEventSource\b/g },
      { name: 'Worker', re: /\bWorker\b/g },
      { name: 'BroadcastChannel', re: /\bBroadcastChannel\b/g },
      { name: 'caches', re: /\bcaches\b/g },
      { name: 'browser.', re: /\bbrowser\./g },
      { name: 'globalThis.fetch', re: /\bglobalThis\.fetch\b/g },
      { name: 'fetch(', re: /\bfetch\s*\(/g }
    ]

    const hits: string[] = []
    for (const { abs, rel } of walkProductionFiles()) {
      if (!rel.startsWith('core/')) continue
      let source = readFileSync(abs, 'utf8')
      if (rel.endsWith('.vue')) source = extractVueScriptAndStyle(source)

      for (const hit of extractImportPaths(source)) {
        if (hit.path === 'vue' || hit.path.startsWith('vue/')) {
          hits.push(`${rel}:${hit.line} import '${hit.path}'`)
        }
      }

      const code = stripStringLiterals(stripComments(source))
      const lineAt = (idx: number): number => code.slice(0, idx).split('\n').length
      const originalLines = source.split('\n')

      for (const { name, re } of forbiddenRes) {
        for (const m of code.matchAll(re)) {
          const line = lineAt(m.index ?? 0)
          const originalSnippet = originalLines[line - 1] ?? ''
          const allowed = CORE_PURITY_ALLOWLIST.some(
            a => a.file === rel && a.pattern.test(originalSnippet)
          )
          if (allowed) continue
          hits.push(`${rel}:${line} ${name}`)
        }
      }
    }

    for (const a of CORE_PURITY_ALLOWLIST) {
      const text = readFileSync(join(SRC_ROOT, a.file), 'utf8')
      expect(text, `core 纯度 allowlist 应仍匹配: ${a.file} (${a.reason})`).toMatch(a.pattern)
    }

    expect(hits, ['core 纯度漂移:', ...hits].join('\n')).toEqual([])
  })
})
