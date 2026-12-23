import { describe, expect, it } from 'vitest'

import {
  createBookmarkMemoryItem,
  createTextExcerptMemoryItem
} from '@/core/memory/create-memory-item'
import { deriveVaultResultView } from '@/pages/vault/vault-result-view'
import type { ExcerptVaultListRow } from '@/pages/vault/vault-excerpt-list-rows'
import { shouldSetExcerptListLoadingOnFlatReload } from '@/pages/vault/vault-excerpt-list-loading'
import {
  buildBrowseFlatSliceFromUnionCache,
  canSyncApplyBrowseFlatFromUnionCache,
  canSyncShowBookmarkTree,
  filterBrowseUnionToExcerptAssets,
  resolveReadyTabSwitchLoadingFlags,
  shouldSetLoadStateLoadingOnPanelLoad
} from '@/pages/vault/vault-panel-tab-switch'

const baseContext = {
  ownerId: '11111111-1111-4111-8111-111111111111',
  sourceLocalProfileId: '22222222-2222-4222-8222-222222222222',
  now: () => '2026-01-01T00:00:00.000Z'
}

function stubRow(id: string): ExcerptVaultListRow {
  return {
    id,
    kind: 'text_excerpt',
    title: id,
    excerpt: id,
    subtitle: '',
    domain: 'ex.example',
    sourceUrl: `https://ex.example/${id}`,
    href: `https://ex.example/${id}`,
    note: null,
    savedAt: '2026-01-01T00:00:00.000Z',
    savedAtLabel: 'Jan 1',
    savedAtTitle: 'Jan 1, 2026',
    updatedAt: '2026-01-01T00:00:00.000Z',
    isAutoExtract: false,
    chromeOnly: false
  }
}

describe('shouldSetLoadStateLoadingOnPanelLoad', () => {
  it('仅非 ready 才置 loading（首屏 / 错误重试）', () => {
    expect(shouldSetLoadStateLoadingOnPanelLoad('loading')).toBe(true)
    expect(shouldSetLoadStateLoadingOnPanelLoad('error')).toBe(true)
    expect(shouldSetLoadStateLoadingOnPanelLoad('ready')).toBe(false)
  })
})

describe('resolveReadyTabSwitchLoadingFlags（防复发契约）', () => {
  it('ready 切 tab：不得进 loadState loading，也不得进 excerptListLoading / 遮罩', () => {
    expect(resolveReadyTabSwitchLoadingFlags('ready')).toEqual({
      setLoadStateLoading: false,
      setExcerptListLoading: false
    })
    expect(shouldSetExcerptListLoadingOnFlatReload('ready')).toBe(false)
  })

  it('首屏 / 错误重试仍可进双 loading 门', () => {
    expect(resolveReadyTabSwitchLoadingFlags('loading')).toEqual({
      setLoadStateLoading: true,
      setExcerptListLoading: true
    })
    expect(resolveReadyTabSwitchLoadingFlags('error')).toEqual({
      setLoadStateLoading: true,
      setExcerptListLoading: true
    })
  })
})

describe('canSyncApplyBrowseFlatFromUnionCache', () => {
  it('无 query 且并集已加载时，全部 / 摘录可同步派生', () => {
    expect(
      canSyncApplyBrowseFlatFromUnionCache({
        hasActiveVaultQuery: false,
        activeFilter: 'all',
        browseUnionAssetsLength: 3
      })
    ).toBe(true)
    expect(
      canSyncApplyBrowseFlatFromUnionCache({
        hasActiveVaultQuery: false,
        activeFilter: 'text_excerpt',
        browseUnionAssetsLength: 3
      })
    ).toBe(true)
  })

  it('有 query / 并集空 / 书签筛选不可同步派生平铺', () => {
    expect(
      canSyncApplyBrowseFlatFromUnionCache({
        hasActiveVaultQuery: true,
        activeFilter: 'all',
        browseUnionAssetsLength: 3
      })
    ).toBe(false)
    expect(
      canSyncApplyBrowseFlatFromUnionCache({
        hasActiveVaultQuery: false,
        activeFilter: 'all',
        browseUnionAssetsLength: 0
      })
    ).toBe(false)
    expect(
      canSyncApplyBrowseFlatFromUnionCache({
        hasActiveVaultQuery: false,
        activeFilter: 'bookmark',
        browseUnionAssetsLength: 3
      })
    ).toBe(false)
  })
})

describe('filterBrowseUnionToExcerptAssets / buildBrowseFlatSliceFromUnionCache', () => {
  const excerptA = createTextExcerptMemoryItem({
    ...baseContext,
    payload: {
      selectedText: 'a',
      sourceUrl: 'https://ex.example/e1',
      pageTitle: 'E1'
    }
  })
  const bookmarkB = createBookmarkMemoryItem({
    ...baseContext,
    payload: {
      title: 'B',
      url: 'https://bk.example/b1',
      domain: 'bk.example'
    }
  })
  const excerptC = createTextExcerptMemoryItem({
    ...baseContext,
    payload: {
      selectedText: 'c',
      sourceUrl: 'https://ex.example/e2',
      pageTitle: 'E2'
    }
  })
  const union = [excerptA, bookmarkB, excerptC]

  it('摘录过滤只留 text_excerpt', () => {
    expect(filterBrowseUnionToExcerptAssets(union).map(item => item.id)).toEqual([
      excerptA.id,
      excerptC.id
    ])
  })

  it('全部切片 total=并集长；摘录切片 total=摘录数', () => {
    const allSlice = buildBrowseFlatSliceFromUnionCache({
      activeFilter: 'all',
      browseUnionAssets: union
    })
    expect(allSlice.total).toBe(3)
    expect(allSlice.items.map(item => item.id)).toEqual([excerptA.id, bookmarkB.id, excerptC.id])

    const excerptSlice = buildBrowseFlatSliceFromUnionCache({
      activeFilter: 'text_excerpt',
      browseUnionAssets: union
    })
    expect(excerptSlice.total).toBe(2)
    expect(excerptSlice.items.map(item => item.id)).toEqual([excerptA.id, excerptC.id])
  })
})

describe('canSyncShowBookmarkTree', () => {
  it('ready + 书签树浏览 + 索引已在 → 可同步显示', () => {
    expect(
      canSyncShowBookmarkTree({
        loadState: 'ready',
        showingBookmarkTreeBrowse: true,
        hasBookmarkIndex: true
      })
    ).toBe(true)
    expect(
      canSyncShowBookmarkTree({
        loadState: 'ready',
        showingBookmarkTreeBrowse: true,
        hasBookmarkIndex: false
      })
    ).toBe(false)
    expect(
      canSyncShowBookmarkTree({
        loadState: 'loading',
        showingBookmarkTreeBrowse: true,
        hasBookmarkIndex: true
      })
    ).toBe(false)
  })
})

describe('ready 切 tab 视图保持列表态', () => {
  it('loadState 保持 ready 时切筛选：视图为 flat/tree，不会掉回 loading', () => {
    const rows = [stubRow('a')]
    const readyFlat = deriveVaultResultView({
      loadState: 'ready',
      errorMessage: '',
      showingBookmarkTreeBrowse: false,
      listRows: rows,
      listTotal: 10,
      hasActiveVaultQuery: false,
      emptyTitle: 'empty',
      emptyBody: 'body',
      emptyShowBookmarkSyncCta: false,
      emptyReserveBookmarkActionSlot: false,
      listRefreshing: false,
      bookmarkIndex: null,
      showBookmarkImportWaiting: false,
      showBookmarkImportFailedEmpty: false,
      showBookmarkImportProgress: false,
      showBookmarkImportFailedBanner: false,
      bookmarkImportDetailLine: '',
      bookmarkImportPercent: undefined,
      bookmarkImportFailedReason: '',
      bookmarkSyncReady: true,
      bookmarkImportStatusSettled: true
    })
    expect(readyFlat.kind).toBe('flat')
    expect(shouldSetLoadStateLoadingOnPanelLoad('ready')).toBe(false)

    // 模拟 ready 切到书签树：loadState 仍 ready → 仍是 tree，不是 loading 骨架
    const readyTree = deriveVaultResultView({
      loadState: 'ready',
      errorMessage: '',
      showingBookmarkTreeBrowse: true,
      listRows: rows,
      listTotal: 16,
      hasActiveVaultQuery: false,
      emptyTitle: 'empty',
      emptyBody: 'body',
      emptyShowBookmarkSyncCta: false,
      emptyReserveBookmarkActionSlot: false,
      listRefreshing: false,
      bookmarkIndex: null,
      showBookmarkImportWaiting: false,
      showBookmarkImportFailedEmpty: false,
      showBookmarkImportProgress: false,
      showBookmarkImportFailedBanner: false,
      bookmarkImportDetailLine: '',
      bookmarkImportPercent: undefined,
      bookmarkImportFailedReason: '',
      bookmarkSyncReady: true,
      bookmarkImportStatusSettled: true
    })
    expect(readyTree.kind).toBe('tree')
    expect(readyTree.kind === 'loading').toBe(false)
  })

  it('ready 切 tab：listRefreshing 须为 false（零模糊遮罩）', () => {
    const flags = resolveReadyTabSwitchLoadingFlags('ready')
    expect(flags.setLoadStateLoading).toBe(false)
    expect(flags.setExcerptListLoading).toBe(false)

    const rows = [stubRow('a')]
    const view = deriveVaultResultView({
      loadState: 'ready',
      errorMessage: '',
      showingBookmarkTreeBrowse: false,
      listRows: rows,
      listTotal: 10,
      hasActiveVaultQuery: false,
      emptyTitle: 'empty',
      emptyBody: 'body',
      emptyShowBookmarkSyncCta: false,
      emptyReserveBookmarkActionSlot: false,
      // 切 tab 策略禁止置 excerptListLoading → listRefreshing 必 false
      listRefreshing: flags.setExcerptListLoading,
      bookmarkIndex: null,
      showBookmarkImportWaiting: false,
      showBookmarkImportFailedEmpty: false,
      showBookmarkImportProgress: false,
      showBookmarkImportFailedBanner: false,
      bookmarkImportDetailLine: '',
      bookmarkImportPercent: undefined,
      bookmarkImportFailedReason: '',
      bookmarkSyncReady: true,
      bookmarkImportStatusSettled: true
    })
    expect(view.kind).toBe('flat')
    if (view.kind === 'flat') {
      expect(view.listRefreshing).toBe(false)
    }
  })
})
