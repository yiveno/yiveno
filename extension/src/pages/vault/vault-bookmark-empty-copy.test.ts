/**
 * 书签 tab 空态：文案面 + 四态表面。
 */
import { describe, expect, it } from 'vitest'

import {
  resolveVaultBookmarkEmptyCopyKind,
  resolveVaultBookmarkTabEmptySurface
} from '@/pages/vault/vault-bookmark-empty-copy'

describe('resolveVaultBookmarkEmptyCopyKind', () => {
  it('未知 → fact（不预设）', () => {
    expect(resolveVaultBookmarkEmptyCopyKind(null)).toBe('fact')
  })

  it('开关关 → sync_off', () => {
    expect(resolveVaultBookmarkEmptyCopyKind(false)).toBe('sync_off')
  })

  it('开关开 → fact', () => {
    expect(resolveVaultBookmarkEmptyCopyKind(true)).toBe('fact')
  })
})

describe('resolveVaultBookmarkTabEmptySurface · 四态', () => {
  it('关 → sync_off', () => {
    expect(
      resolveVaultBookmarkTabEmptySurface({
        chromeBookmarkSyncEnabled: false,
        importStatus: 'completed',
        bookmarkCount: 0
      })
    ).toBe('sync_off')
  })

  it('导入中且空 → importing', () => {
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
        importStatus: 'pending',
        bookmarkCount: 0
      })
    ).toBe('importing')
  })

  it('开仍空 → sync_on_empty', () => {
    expect(
      resolveVaultBookmarkTabEmptySurface({
        chromeBookmarkSyncEnabled: true,
        importStatus: 'completed',
        bookmarkCount: 0
      })
    ).toBe('sync_on_empty')
    expect(
      resolveVaultBookmarkTabEmptySurface({
        chromeBookmarkSyncEnabled: null,
        importStatus: null,
        bookmarkCount: 0
      })
    ).toBe('sync_on_empty')
  })

  it('失败且空 → import_failed', () => {
    expect(
      resolveVaultBookmarkTabEmptySurface({
        chromeBookmarkSyncEnabled: true,
        importStatus: 'failed',
        bookmarkCount: 0
      })
    ).toBe('import_failed')
  })
})
