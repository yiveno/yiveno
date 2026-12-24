/**
 * 金库空状态契约：全部/摘录事实面；书签四态；云拉回禁用词；开关/骨架接线。
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

import { describe, expect, it } from 'vitest'

import {
  resolveVaultBookmarkEmptyCopyKind,
  resolveVaultBookmarkTabEmptySurface
} from '@/pages/vault/vault-bookmark-empty-copy'

const REPO_ROOT = join(import.meta.dirname, '../../../..')
const EN_MESSAGES = join(REPO_ROOT, 'extension/public/_locales/en/messages.json')
const ZH_MESSAGES = join(REPO_ROOT, 'extension/public/_locales/zh_CN/messages.json')
const VAULT_RESULT = join(REPO_ROOT, 'extension/src/pages/vault/VaultResultContent.vue')
const VAULT_PAGE = join(REPO_ROOT, 'extension/src/pages/vault/Vault.vue')

type MessagesJson = Record<string, { message?: string }>

function loadMessages(path: string): MessagesJson {
  return JSON.parse(readFileSync(path, 'utf8')) as MessagesJson
}

/** 全部/摘录事实空态禁止出现的同步类词面。 */
const FACT_SYNC_REASON_PATTERNS: RegExp[] = [
  /cloud\s*sync/i,
  /sync\s*is\s*off/i,
  /turn\s*on\s*.*sync/i,
  /auto-?add/i,
  /云同步/,
  /书签同步/,
  /自动收录/,
  /开启.*同步/,
  /打开云同步/,
  /还没开云/
]

function assertNoSyncReasonWords(label: string, text: string): void {
  for (const pattern of FACT_SYNC_REASON_PATTERNS) {
    expect(text, `${label} 不得含同步类词（命中 ${pattern}）`).not.toMatch(pattern)
  }
}

describe('vault empty copy · 诚实分态', () => {
  it('全部/摘录空态 title/body 不含同步类预设原因（en + zh_CN）', () => {
    const en = loadMessages(EN_MESSAGES)
    const zh = loadMessages(ZH_MESSAGES)
    const keys = [
      'vault_empty_all_title',
      'vault_empty_all_body',
      'vault_empty_bookmarks_title',
      'vault_empty_bookmarks_body',
      'vault_empty_excerpts_title',
      'vault_empty_excerpts_body'
    ] as const

    for (const key of keys) {
      for (const [locale, bag] of [
        ['en', en],
        ['zh_CN', zh]
      ] as const) {
        const text = bag[key]?.message ?? ''
        expect(text.length, `${locale} ${key}`).toBeGreaterThan(0)
        assertNoSyncReasonWords(`${locale} ${key}`, text)
      }
    }
  })

  it('书签四态：关 / 导入中 / 开空 / 失败', () => {
    expect(resolveVaultBookmarkEmptyCopyKind(null)).toBe('fact')
    expect(resolveVaultBookmarkEmptyCopyKind(true)).toBe('fact')
    expect(resolveVaultBookmarkEmptyCopyKind(false)).toBe('sync_off')

    expect(
      resolveVaultBookmarkTabEmptySurface({
        chromeBookmarkSyncEnabled: false,
        importStatus: 'completed',
        bookmarkCount: 0
      })
    ).toBe('sync_off')
    expect(
      resolveVaultBookmarkTabEmptySurface({
        chromeBookmarkSyncEnabled: true,
        importStatus: 'running',
        bookmarkCount: 0
      })
    ).toBe('importing')
    expect(
      resolveVaultBookmarkTabEmptySurface({
        chromeBookmarkSyncEnabled: true,
        importStatus: 'completed',
        bookmarkCount: 0
      })
    ).toBe('sync_on_empty')
    expect(
      resolveVaultBookmarkTabEmptySurface({
        chromeBookmarkSyncEnabled: true,
        importStatus: 'failed',
        bookmarkCount: 0
      })
    ).toBe('import_failed')

    const en = loadMessages(EN_MESSAGES)
    const zh = loadMessages(ZH_MESSAGES)
    for (const [locale, bag] of [
      ['en', en],
      ['zh_CN', zh]
    ] as const) {
      const factTitle = bag.vault_empty_bookmarks_title?.message ?? ''
      expect(factTitle.length, `${locale} title`).toBeGreaterThan(0)
      assertNoSyncReasonWords(`${locale} vault_empty_bookmarks_title`, factTitle)
      const factBody = bag.vault_empty_bookmarks_body?.message ?? ''
      expect(factBody.length, `${locale} body`).toBeGreaterThan(0)
      assertNoSyncReasonWords(`${locale} vault_empty_bookmarks_body`, factBody)
      const syncOffBody = bag.vault_empty_bookmarks_sync_off_body?.message ?? ''
      expect(syncOffBody.length).toBeGreaterThan(0)
      expect(bag.settings_toggle_chrome_bookmark_sync?.message ?? '').toMatch(
        locale === 'zh_CN' ? /自动收录/ : /Auto-add/i
      )
      expect(bag.vault_bookmark_sync_capsule_on?.message ?? '').toMatch(
        locale === 'zh_CN' ? /书签同步已开启/ : /Bookmark sync is on/i
      )
      expect(bag.vault_bookmark_sync_capsule_off?.message ?? '').toMatch(
        locale === 'zh_CN' ? /书签同步已关闭/ : /Bookmark sync is off/i
      )
    }
  })

  it('关态接线：顶栏同步胶囊 + updateUserSettings；导入中挂树骨架；失败挂 retry', () => {
    const resultVue = readFileSync(VAULT_RESULT, 'utf8')
    const vaultVue = readFileSync(VAULT_PAGE, 'utf8')

    // 开关并入顶栏 VaultBookmarkSyncCapsule；结果区 / 空态不再挂第二处
    expect(vaultVue).toContain('VaultBookmarkSyncCapsule')
    expect(vaultVue).toContain('vault-panel-header-lead')
    expect(resultVue).not.toContain('VaultBookmarkSyncCapsule')
    expect(resultVue).not.toContain('vault-bookmark-sync-switch-row')
    expect(resultVue).not.toContain('VaultBookmarkSyncStatusRow')
    expect(resultVue).not.toContain('openBookmarkSyncSettings')
    expect(resultVue).not.toContain('popup_empty_import_bookmarks')

    expect(resultVue).toContain('vault-bookmark-import-skeleton')
    expect(resultVue).toContain("importSurface.type === 'waiting'")
    expect(resultVue).toContain('vault-skeleton-list--tree')

    expect(resultVue).toContain('vault-bookmark-import-failed')
    expect(resultVue).toContain('retryBookmarkImport')

    expect(vaultVue).toContain('updateUserSettings')
    expect(vaultVue).toContain('chromeBookmarkSyncEnabled: nextValue')
    expect(vaultVue).toContain('handleChromeBookmarkSyncToggle')
  })

  it('已删除 empty_vault_signed_in_sync_off_* 死键', () => {
    const en = loadMessages(EN_MESSAGES)
    const zh = loadMessages(ZH_MESSAGES)
    expect(en).not.toHaveProperty('empty_vault_signed_in_sync_off_title')
    expect(en).not.toHaveProperty('empty_vault_signed_in_sync_off_body')
    expect(zh).not.toHaveProperty('empty_vault_signed_in_sync_off_title')
    expect(zh).not.toHaveProperty('empty_vault_signed_in_sync_off_body')
  })

  it('云拉回空态文案不含 library / 资料库', () => {
    const en = loadMessages(EN_MESSAGES)
    const zh = loadMessages(ZH_MESSAGES)
    const enKeys = [
      'empty_vault_cloud_pulling_title',
      'empty_vault_cloud_pulling_body',
      'empty_vault_cloud_failed_title',
      'empty_vault_cloud_failed_body'
    ] as const
    for (const key of enKeys) {
      const text = en[key]?.message ?? ''
      expect(text, `en ${key}`).not.toMatch(/\blibrary\b/i)
    }
    for (const key of enKeys) {
      const text = zh[key]?.message ?? ''
      expect(text, `zh ${key}`).not.toContain('资料库')
    }
  })
})
