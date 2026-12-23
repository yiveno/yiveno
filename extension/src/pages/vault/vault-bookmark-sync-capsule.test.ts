/**
 * 金库书签 tab 同步胶囊：四态派生 + 顶栏位置接线契约。
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

import { describe, expect, it } from 'vitest'

import {
  isVaultBookmarkSyncCapsuleInteractive,
  resolveVaultBookmarkSyncCapsuleIcon,
  resolveVaultBookmarkSyncCapsuleKind,
  resolveVaultBookmarkSyncCapsuleMessageKey
} from '@/pages/vault/vault-bookmark-sync-capsule'
import { APP_ICON_LUCIDE_SOURCE, getAppIconNodes } from '@/ui/icons/icon-paths'

const REPO_ROOT = join(import.meta.dirname, '../../../..')
const EN_MESSAGES = join(REPO_ROOT, 'extension/public/_locales/en/messages.json')
const ZH_MESSAGES = join(REPO_ROOT, 'extension/public/_locales/zh_CN/messages.json')
const VAULT_RESULT = join(REPO_ROOT, 'extension/src/pages/vault/VaultResultContent.vue')
const VAULT_PAGE = join(REPO_ROOT, 'extension/src/pages/vault/Vault.vue')
const CAPSULE = join(REPO_ROOT, 'extension/src/pages/vault/VaultBookmarkSyncCapsule.vue')
const SYNC_SERVICE = join(
  REPO_ROOT,
  'extension/src/application/capture/chrome-bookmark-sync-service.ts'
)
const ACTIVITY = join(
  REPO_ROOT,
  'extension/src/application/capture/chrome-bookmark-sync-activity.ts'
)
const ICON_PATHS = join(REPO_ROOT, 'extension/src/ui/icons/icon-paths.ts')

type MessagesJson = Record<string, { message?: string }>

function loadMessages(path: string): MessagesJson {
  return JSON.parse(readFileSync(path, 'utf8')) as MessagesJson
}

describe('vault bookmark sync capsule · 四态', () => {
  it('未知 / 开 / 关 / 同步中', () => {
    expect(
      resolveVaultBookmarkSyncCapsuleKind({
        chromeBookmarkSyncEnabled: null,
        syncing: false
      })
    ).toBe('unknown')
    expect(
      resolveVaultBookmarkSyncCapsuleKind({
        chromeBookmarkSyncEnabled: true,
        syncing: false
      })
    ).toBe('on')
    expect(
      resolveVaultBookmarkSyncCapsuleKind({
        chromeBookmarkSyncEnabled: false,
        syncing: false
      })
    ).toBe('off')
    expect(
      resolveVaultBookmarkSyncCapsuleKind({
        chromeBookmarkSyncEnabled: true,
        syncing: true
      })
    ).toBe('syncing')
  })

  it('文案 / 图标 / 可点：未知空；同步中不可点', () => {
    expect(resolveVaultBookmarkSyncCapsuleMessageKey('unknown')).toBeNull()
    expect(resolveVaultBookmarkSyncCapsuleMessageKey('on')).toBe('vault_bookmark_sync_capsule_on')
    expect(resolveVaultBookmarkSyncCapsuleMessageKey('off')).toBe('vault_bookmark_sync_capsule_off')
    expect(resolveVaultBookmarkSyncCapsuleMessageKey('syncing')).toBe(
      'vault_bookmark_sync_capsule_syncing'
    )

    expect(resolveVaultBookmarkSyncCapsuleIcon('on')).toBe('refresh')
    expect(resolveVaultBookmarkSyncCapsuleIcon('syncing')).toBe('refresh')
    expect(resolveVaultBookmarkSyncCapsuleIcon('off')).toBe('refresh_off')
    expect(resolveVaultBookmarkSyncCapsuleIcon('unknown')).toBeNull()

    expect(isVaultBookmarkSyncCapsuleInteractive('on')).toBe(true)
    expect(isVaultBookmarkSyncCapsuleInteractive('off')).toBe(true)
    expect(isVaultBookmarkSyncCapsuleInteractive('syncing')).toBe(false)
    expect(isVaultBookmarkSyncCapsuleInteractive('unknown')).toBe(false)
  })

  it('en + zh_CN 文案对齐「书签同步…」；tooltip 仅时间', () => {
    const en = loadMessages(EN_MESSAGES)
    const zh = loadMessages(ZH_MESSAGES)

    expect(zh.vault_bookmark_sync_capsule_on?.message).toBe('书签同步已开启')
    expect(zh.vault_bookmark_sync_capsule_off?.message).toBe('书签同步已关闭')
    expect(zh.vault_bookmark_sync_capsule_syncing?.message).toBe('同步中')
    expect(en.vault_bookmark_sync_capsule_on?.message).toMatch(/Bookmark sync is on/i)
    expect(en.vault_bookmark_sync_capsule_off?.message).toMatch(/Bookmark sync is off/i)
    expect(en.vault_bookmark_sync_capsule_syncing?.message).toMatch(/Syncing/i)

    expect(zh.vault_bookmark_sync_capsule_last_synced?.message).toMatch(/最后同步/)
    expect(en.vault_bookmark_sync_capsule_last_synced?.message).toMatch(/Last synced/i)
    expect(en).not.toHaveProperty('vault_bookmark_sync_capsule_tooltip_with_time')
    expect(zh).not.toHaveProperty('vault_bookmark_sync_capsule_tooltip_with_time')
  })

  it('refresh_off 已按 Lucide RefreshCwOff 注册', () => {
    const source = readFileSync(ICON_PATHS, 'utf8')
    expect(source).toContain("'refresh_off'")
    expect(APP_ICON_LUCIDE_SOURCE.refresh_off).toBe('RefreshCwOff')
    expect(getAppIconNodes('refresh_off').length).toBeGreaterThan(0)
  })
})

describe('vault bookmark sync capsule · 接线契约', () => {
  it('胶囊在顶栏中列；结果区不挂；仅书签 tab', () => {
    const resultVue = readFileSync(VAULT_RESULT, 'utf8')
    const vaultVue = readFileSync(VAULT_PAGE, 'utf8')
    const capsuleVue = readFileSync(CAPSULE, 'utf8')

    expect(vaultVue).toContain('vault-panel-header-lead')
    expect(vaultVue).toContain('vault-panel-header-center')
    expect(vaultVue).toContain('VaultBookmarkSyncCapsule')
    expect(vaultVue).toContain("activeFilter === 'bookmark'")
    expect(vaultVue).toContain('bookmarkCapsuleSyncing')
    expect(vaultVue).toContain('bookmarkCapsuleLastSyncedAt')
    expect(vaultVue).toContain('handleBookmarkSyncActivityStorageChanged')

    // 胶囊挂在中列，不在左计数列
    const centerBlock = vaultVue.match(
      /vault-panel-header-center[\s\S]*?vault-panel-header-actions/
    )
    expect(centerBlock?.[0] ?? '').toContain('VaultBookmarkSyncCapsule')
    const leadBlock = vaultVue.match(/vault-panel-header-lead[\s\S]*?vault-panel-header-center/)
    expect(leadBlock?.[0] ?? '').not.toContain('VaultBookmarkSyncCapsule')

    // 结果区不再挂胶囊
    expect(resultVue).not.toContain('VaultBookmarkSyncCapsule')
    expect(resultVue).not.toContain('showBookmarkSyncStatusRow')
    expect(resultVue).not.toContain('AppSwitch')

    expect(capsuleVue).toContain('role="switch"')
    expect(capsuleVue).toContain('vault_bookmark_sync_capsule_last_synced')
    expect(capsuleVue).not.toContain('AppSwitch')
  })

  it('顶栏三列 1fr/auto/1fr：胶囊几何居中，左右等宽不随内容偏移', () => {
    const vaultVue = readFileSync(VAULT_PAGE, 'utf8')
    expect(vaultVue).toMatch(
      /\.vault-panel-header\s*\{[\s\S]*?grid-template-columns:\s*minmax\(0,\s*1fr\)\s+auto\s+minmax\(0,\s*1fr\)/
    )
    expect(vaultVue).toContain('vault-panel-header-center')
    expect(vaultVue).toMatch(/\.vault-panel-header-center\s*\{[\s\S]*?justify-self:\s*center/)
    expect(vaultVue).toMatch(/\.vault-panel-header-lead\s*\{[\s\S]*?justify-content:\s*flex-start/)
    expect(vaultVue).toMatch(/\.vault-panel-header-actions\s*\{[\s\S]*?justify-content:\s*flex-end/)
    // 右列 stretch 填满 1fr：搜索加宽只吃右列，中心不动
    expect(vaultVue).toMatch(/\.vault-panel-header-actions\s*\{[\s\S]*?justify-self:\s*stretch/)
    expect(vaultVue).toMatch(/\.vault-panel-header-actions\s*\{[\s\S]*?width:\s*100%/)
  })

  it('增量路径包裹 withChromeBookmarkSyncActivity（同步中接线）', () => {
    const syncService = readFileSync(SYNC_SERVICE, 'utf8')
    const activity = readFileSync(ACTIVITY, 'utf8')
    expect(activity).toContain('beginChromeBookmarkSyncActivity')
    expect(activity).toContain('endChromeBookmarkSyncActivity')
    expect(syncService).toContain('withChromeBookmarkSyncActivity')
    expect(syncService).toMatch(/handleChromeBookmarkCreated[\s\S]*withChromeBookmarkSyncActivity/)
    expect(syncService).toMatch(/handleChromeBookmarkChanged[\s\S]*withChromeBookmarkSyncActivity/)
    expect(syncService).toMatch(/handleChromeBookmarkRemoved[\s\S]*withChromeBookmarkSyncActivity/)
    expect(syncService).toMatch(
      /flushPendingChromeBookmarkSync[\s\S]*withChromeBookmarkSyncActivity/
    )
  })
})

describe('vault toolbar search · 展开态单层边框与对称槽', () => {
  it('focus-within 无 outline；只加深 border-color；内层 borderless', () => {
    const vaultVue = readFileSync(VAULT_PAGE, 'utf8')
    const appInputVue = readFileSync(join(REPO_ROOT, 'extension/src/ui/AppInput.vue'), 'utf8')

    expect(vaultVue).toMatch(/\.vault-toolbar-search\s*\{[^}]*border:\s*1px solid transparent/)
    expect(vaultVue).toMatch(
      /\.vault-toolbar-search--expanded\s*\{[^}]*border-color:\s*var\(--border-strong\)/
    )

    // 焦点：只加深外围 border；focus-within 块内必须 outline:none（禁 2px/offset 叠双线）
    expect(vaultVue).toMatch(
      /\.vault-toolbar-search--expanded:focus-within\s*\{[^}]*border-color:\s*var\(--focus-ring\)/
    )
    expect(vaultVue).toMatch(
      /\.vault-toolbar-search--expanded:focus-within\s*\{[^}]*outline:\s*none/
    )
    expect(vaultVue).toMatch(
      /\.vault-toolbar-search--expanded:focus-within\s*\{[^}]*box-shadow:\s*none/
    )
    // 展开态灭尽子孙 outline（含 lead :focus-visible 2px/offset 1px）
    expect(vaultVue).toMatch(
      /\.vault-toolbar-search--expanded :is\(:focus,\s*:focus-visible,\s*:focus-within\)\s*\{[^}]*outline:\s*none/
    )

    expect(vaultVue).toMatch(/chrome="borderless"/)
    expect(appInputVue).toMatch(/\.app-input--borderless[\s\S]*?border:\s*none/)
  })

  it('左右槽同宽 40px；padding-inline 两侧 --space-xs 对称', () => {
    const vaultVue = readFileSync(VAULT_PAGE, 'utf8')

    expect(vaultVue).toMatch(
      /\.vault-toolbar-search--expanded \.vault-toolbar-search-icon-btn\s*\{[^}]*width:\s*40px/
    )
    expect(vaultVue).toMatch(
      /\.vault-toolbar-search--expanded \.vault-toolbar-search-icon-btn\s*\{[^}]*height:\s*40px/
    )
    expect(vaultVue).toMatch(
      /\.vault-toolbar-search--expanded \.vault-toolbar-search-clear\s*\{[^}]*width:\s*40px/
    )
    expect(vaultVue).toMatch(/\.vault-toolbar-search-clear\s*\{[^}]*--app-icon-button-size:\s*40px/)
    expect(vaultVue).toMatch(
      /\.vault-toolbar-search--expanded \.vault-toolbar-search-input\s*\{[^}]*--app-input-padding:\s*0 var\(--space-xs\)/
    )
  })

  it('展开态清除恒在：无 v-if；空/有值走 disabled；展开恒 opacity:1', () => {
    const vaultVue = readFileSync(VAULT_PAGE, 'utf8')

    expect(vaultVue).not.toMatch(/v-if="[^"]*"[\s\S]{0,80}vault-toolbar-search-clear/)
    expect(vaultVue).not.toMatch(/vault-toolbar-search-clear[\s\S]{0,120}v-if=/)
    expect(vaultVue).toContain('class="vault-toolbar-search-clear"')
    expect(vaultVue).toContain(':disabled="vaultToolbarSearchA11y.clearDisabled"')
    expect(vaultVue).toMatch(
      /\.vault-toolbar-search--expanded \.vault-toolbar-search-clear\s*\{[^}]*opacity:\s*1/
    )
    expect(vaultVue).toContain('vaultSearchHasQuery')
  })

  it('右侧操作组 flex-shrink:0；搜索 min-width:0 且 max-width 预留操作组宽', () => {
    const vaultVue = readFileSync(VAULT_PAGE, 'utf8')

    expect(vaultVue).toContain('class="vault-toolbar-browse-actions"')
    expect(vaultVue).toMatch(/\.vault-toolbar-browse-actions\s*\{[^}]*flex-shrink:\s*0/)
    expect(vaultVue).toMatch(/\.vault-toolbar-browse-actions\s*\{[^}]*min-width:\s*max-content/)
    expect(vaultVue).toMatch(/\.vault-toolbar-search--expanded\s*\{[^}]*min-width:\s*0/)
    expect(vaultVue).toContain('--vault-toolbar-browse-actions-reserve')
    expect(vaultVue).toMatch(
      /max-width:\s*min\(\s*16rem,\s*calc\(100% - var\(--space-sm\) - var\(--vault-toolbar-browse-actions-reserve\)\)\s*\)/
    )
    expect(vaultVue).toMatch(/\.vault-toolbar-search--expanded\s*\{[^}]*flex:\s*1 1 auto/)
    expect(vaultVue).toMatch(/\.vault-panel-header-actions\s*\{[^}]*overflow:\s*visible/)
  })

  it('树钮：书签 tab 恒挂；禁用看 displayedItemCount（当前展示）；有匹配才清查询', () => {
    const vaultVue = readFileSync(VAULT_PAGE, 'utf8')
    const toggleSrc = readFileSync(
      join(REPO_ROOT, 'extension/src/pages/vault/vault-tree-expand-toggle.ts'),
      'utf8'
    )

    expect(toggleSrc).toMatch(
      /export function shouldShowVaultTreeExpandToggle\(input: \{\s*activeFilter: string\s*\}\)/
    )
    expect(toggleSrc).toContain("return input.activeFilter === 'bookmark'")
    expect(toggleSrc).toContain('displayedItemCount')
    expect(toggleSrc).toContain('return input.displayedItemCount <= 0')
    expect(toggleSrc).not.toContain('bookmarkItemCount')
    expect(toggleSrc).not.toContain('searchUiExpanded')

    expect(vaultVue).toContain(':disabled="treeExpandToggleDisabled"')
    expect(vaultVue).toContain('bookmarkDisplayedItemCount')
    expect(vaultVue).toContain('shouldClearQueryBeforeTreeExpandToggle')
    expect(vaultVue).toContain('displayedItemCount: bookmarkDisplayedItemCount.value')
    expect(vaultVue).toContain('data-testid="vault-tree-expand-toggle"')
    expect(vaultVue).toContain(':disabled="toolbarBrowseActionDisabled"')
    expect(vaultVue).toContain(':disabled="toolbarBrowseEditDisabled"')
    expect(vaultVue).toContain('requireItems: false')
    expect(vaultVue).toContain('requireItems: true')
  })
})
