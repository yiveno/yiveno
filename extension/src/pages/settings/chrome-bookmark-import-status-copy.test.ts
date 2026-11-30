import { describe, expect, it } from 'vitest'

import type { ChromeBookmarkImportState } from '@/core/memory/chrome-bookmark-import-state'
import {
  resolveChromeBookmarkImportEntryVisible,
  resolveChromeBookmarkImportStatusView
} from '@/pages/settings/chrome-bookmark-import-status-copy'

function makeState(
  overrides: Partial<ChromeBookmarkImportState> & Pick<ChromeBookmarkImportState, 'status'>
): ChromeBookmarkImportState {
  return {
    importedCount: 0,
    ...overrides
  }
}

describe('resolveChromeBookmarkImportStatusView', () => {
  it('state 为 null 且查询成功 → none', () => {
    expect(resolveChromeBookmarkImportStatusView(null, true, undefined, null)).toEqual({
      kind: 'none'
    })
  })

  it('查询失败 → query_failed（透传 errorCode；无则 null）', () => {
    expect(
      resolveChromeBookmarkImportStatusView(null, false, 'IMPORT_STATUS_READ_FAILED', 0)
    ).toEqual({
      kind: 'query_failed',
      errorCode: 'IMPORT_STATUS_READ_FAILED'
    })
    expect(resolveChromeBookmarkImportStatusView(null, false, undefined, 0)).toEqual({
      kind: 'query_failed',
      errorCode: null
    })
  })

  it('running 且有总数 → running + totalCount', () => {
    expect(
      resolveChromeBookmarkImportStatusView(
        makeState({ status: 'running', importedCount: 12, totalCount: 80 }),
        true,
        undefined,
        0
      )
    ).toEqual({ kind: 'running', importedCount: 12, totalCount: 80 })
  })

  it('running/pending 无总数或 total≤0 → totalCount null', () => {
    expect(
      resolveChromeBookmarkImportStatusView(
        makeState({ status: 'running', importedCount: 3 }),
        true,
        undefined,
        0
      )
    ).toEqual({ kind: 'running', importedCount: 3, totalCount: null })
    expect(
      resolveChromeBookmarkImportStatusView(
        makeState({ status: 'pending', importedCount: 0, totalCount: 0 }),
        true,
        undefined,
        0
      )
    ).toEqual({ kind: 'running', importedCount: 0, totalCount: null })
  })

  it('completed + 库存>0 → completed + bookmarkCount（库存数）', () => {
    expect(
      resolveChromeBookmarkImportStatusView(
        makeState({ status: 'completed', importedCount: 42 }),
        true,
        undefined,
        17
      )
    ).toEqual({ kind: 'completed', bookmarkCount: 17 })
  })

  it('completed + 库存 0 → none', () => {
    expect(
      resolveChromeBookmarkImportStatusView(
        makeState({ status: 'completed', importedCount: 42 }),
        true,
        undefined,
        0
      )
    ).toEqual({ kind: 'none' })
  })

  it('completed + 库存 null → none', () => {
    expect(
      resolveChromeBookmarkImportStatusView(
        makeState({ status: 'completed', importedCount: 42 }),
        true,
        undefined,
        null
      )
    ).toEqual({ kind: 'none' })
  })

  it('running + 库存>0 仍为 running 进度（不看库存）', () => {
    expect(
      resolveChromeBookmarkImportStatusView(
        makeState({ status: 'running', importedCount: 5, totalCount: 20 }),
        true,
        undefined,
        99
      )
    ).toEqual({ kind: 'running', importedCount: 5, totalCount: 20 })
  })

  it('failed 有 code → failed + errorCode', () => {
    expect(
      resolveChromeBookmarkImportStatusView(
        makeState({
          status: 'failed',
          importedCount: 1,
          errorCode: 'BOOKMARK_IMPORT_READ_FAILED'
        }),
        true,
        undefined,
        0
      )
    ).toEqual({ kind: 'failed', errorCode: 'BOOKMARK_IMPORT_READ_FAILED' })
  })

  it('failed 无 code → failed + null', () => {
    expect(
      resolveChromeBookmarkImportStatusView(
        makeState({ status: 'failed', importedCount: 0 }),
        true,
        undefined,
        0
      )
    ).toEqual({ kind: 'failed', errorCode: null })
  })
})

describe('resolveChromeBookmarkImportEntryVisible', () => {
  it('库存 0 → 显示入口', () => {
    expect(resolveChromeBookmarkImportEntryVisible({ inventoryCount: 0, statusKind: 'none' })).toBe(
      true
    )
    expect(
      resolveChromeBookmarkImportEntryVisible({ inventoryCount: 0, statusKind: 'completed' })
    ).toBe(true)
  })

  it('库存>0 + completed → 隐藏', () => {
    expect(
      resolveChromeBookmarkImportEntryVisible({ inventoryCount: 12, statusKind: 'completed' })
    ).toBe(false)
  })

  it('库存>0 + running → 显示', () => {
    expect(
      resolveChromeBookmarkImportEntryVisible({ inventoryCount: 12, statusKind: 'running' })
    ).toBe(true)
  })

  it('库存>0 + failed → 显示', () => {
    expect(
      resolveChromeBookmarkImportEntryVisible({ inventoryCount: 12, statusKind: 'failed' })
    ).toBe(true)
  })

  it('库存>0 + none → 隐藏', () => {
    expect(
      resolveChromeBookmarkImportEntryVisible({ inventoryCount: 12, statusKind: 'none' })
    ).toBe(false)
  })

  it('库存 null → 隐藏（含 failed）', () => {
    expect(
      resolveChromeBookmarkImportEntryVisible({ inventoryCount: null, statusKind: 'none' })
    ).toBe(false)
    expect(
      resolveChromeBookmarkImportEntryVisible({ inventoryCount: null, statusKind: 'failed' })
    ).toBe(false)
  })
})
