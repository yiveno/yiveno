/**
 * DEV 清理服务：dryRun 零写入 + 与执行计数同源。
 */

import { beforeEach, describe, expect, it, vi } from 'vitest'

import type { MemoryItem } from '@/core/memory/memory-item'

const mocks = vi.hoisted(() => ({
  softDelete: vi.fn(),
  detachChromeBookmarkLink: vi.fn(),
  listAllByOwnerId: vi.fn(),
  wipeAllChromeBookmarkChildren: vi.fn(),
  clearProbeKeyIdMap: vi.fn(),
  pruneProbeKeyIdMapByMemoryIds: vi.fn(),
  readProbeKeyIdMap: vi.fn(),
  readProbeUsersimBehaviorUrls: vi.fn(),
  clearProbeUsersimBehaviorUrls: vi.fn(),
  deleteByOwnerUrls: vi.fn(),
  ensureReadyForOwner: vi.fn(),
  getCurrentOwnerId: vi.fn(),
  removeTree: vi.fn(),
  getTree: vi.fn(),
  getSubTree: vi.fn()
}))

vi.mock('@/infrastructure/indexeddb/memory-item-repository', () => ({
  memoryItemRepository: {
    listAllByOwnerId: mocks.listAllByOwnerId,
    softDelete: mocks.softDelete,
    detachChromeBookmarkLink: mocks.detachChromeBookmarkLink
  }
}))

vi.mock('@/infrastructure/identity/local-profile-service', () => ({
  getCurrentOwnerId: mocks.getCurrentOwnerId
}))

vi.mock('@/infrastructure/indexeddb/keyword-index-repository', () => ({
  keywordIndexRepository: {
    ensureReadyForOwner: mocks.ensureReadyForOwner
  }
}))

vi.mock('@/infrastructure/debug/probe/probe-key-id-map-storage', () => ({
  clearProbeKeyIdMap: mocks.clearProbeKeyIdMap,
  pruneProbeKeyIdMapByMemoryIds: mocks.pruneProbeKeyIdMapByMemoryIds,
  readProbeKeyIdMap: mocks.readProbeKeyIdMap
}))

vi.mock('@/infrastructure/debug/probe/probe-usersim-behavior-urls-storage', () => ({
  readProbeUsersimBehaviorUrls: mocks.readProbeUsersimBehaviorUrls,
  clearProbeUsersimBehaviorUrls: mocks.clearProbeUsersimBehaviorUrls
}))

vi.mock('@/infrastructure/indexeddb/behavior-stats-repository', () => ({
  behaviorStatsRepository: {
    deleteByOwnerUrls: mocks.deleteByOwnerUrls
  }
}))

vi.mock('@/infrastructure/debug/probe/recall-probe-seed-service', async importOriginal => {
  const actual =
    await importOriginal<typeof import('@/infrastructure/debug/probe/recall-probe-seed-service')>()
  return {
    ...actual,
    wipeAllChromeBookmarkChildren: mocks.wipeAllChromeBookmarkChildren
  }
})

vi.mock('@/infrastructure/logging/logger', () => ({
  logger: {
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    debug: vi.fn()
  }
}))

vi.mock('@/infrastructure/logging/flow-log', () => ({
  flowStart: vi.fn(() => 1),
  flowOk: vi.fn(),
  flowFail: vi.fn()
}))

import { cleanupProbeVault } from '@/infrastructure/debug/probe/recall-probe-cleanup-service'

const OWNER_ID = '00000000-0000-4000-8000-000000000099'

function bookmark(partial: {
  id: string
  url: string
  title: string
  chromeBookmarkId?: string
  note?: string
}): MemoryItem {
  return {
    id: partial.id,
    ownerId: OWNER_ID,
    sourceLocalProfileId: '00000000-0000-4000-8000-000000000098',
    type: 'bookmark',
    clues: {
      keywords: [],
      entities: [],
      tags: [],
      openCount: 0,
      settledCount: 0,
      dismissCount: 0,
      ...(partial.note ? { note: partial.note } : {})
    },
    createdAt: '2026-08-01T12:00:00.000Z',
    updatedAt: '2026-08-01T12:00:00.000Z',
    deletedAt: null,
    payload: {
      url: partial.url,
      title: partial.title,
      domain: new URL(partial.url).hostname,
      ...(partial.chromeBookmarkId ? { chromeBookmarkId: partial.chromeBookmarkId } : {})
    }
  }
}

function excerpt(partial: {
  id: string
  sourceUrl: string
  selectedText: string
  note?: string
}): MemoryItem {
  return {
    id: partial.id,
    ownerId: OWNER_ID,
    sourceLocalProfileId: '00000000-0000-4000-8000-000000000098',
    type: 'text_excerpt',
    clues: {
      keywords: [],
      entities: [],
      tags: [],
      openCount: 0,
      settledCount: 0,
      dismissCount: 0,
      ...(partial.note ? { note: partial.note } : {})
    },
    createdAt: '2026-08-01T12:00:00.000Z',
    updatedAt: '2026-08-01T12:00:00.000Z',
    deletedAt: null,
    payload: {
      sourceUrl: partial.sourceUrl,
      selectedText: partial.selectedText,
      pageTitle: 'Probe cleanup fixture',
      domain: new URL(partial.sourceUrl).hostname
    }
  }
}

/** 书签栏：种库夹 Research（含 1 书签）+ 真实书签。 */
function stubChromeBookmarkTree(): void {
  const researchFolder = {
    id: 'folder-research',
    title: 'Research',
    children: [
      {
        id: 'chrome-bm-1',
        title: 'Noise in folder',
        url: 'https://www.nytimes.com/probe/bm/1',
        parentId: 'folder-research'
      }
    ]
  }
  const realBookmark = {
    id: 'chrome-real-1',
    title: 'Real bookmark',
    url: 'https://example.com/real',
    parentId: '1'
  }
  mocks.getTree.mockResolvedValue([
    {
      id: '0',
      title: '',
      children: [
        {
          id: '1',
          title: 'Bookmarks bar',
          children: [researchFolder, realBookmark]
        }
      ]
    }
  ])
  mocks.getSubTree.mockImplementation(async (rootId: string) => {
    if (rootId === 'folder-research') {
      return [researchFolder]
    }
    return []
  })
  mocks.removeTree.mockResolvedValue(undefined)
}

describe('cleanupProbeVault', () => {
  const noiseBookmark = bookmark({
    id: '11111111-1111-4111-8111-111111111101',
    url: 'https://www.nytimes.com/probe/bm/1',
    title: 'Noise BM',
    chromeBookmarkId: 'chrome-bm-1',
    note: 'noise note 1'
  })
  const noiseExcerpt = excerpt({
    id: '11111111-1111-4111-8111-111111111102',
    sourceUrl: 'https://linear.app/blog/yiveno-div/excerpt/3',
    selectedText: 'filler excerpt body'
  })
  const keptBookmark = bookmark({
    id: '11111111-1111-4111-8111-111111111103',
    url: 'https://example.com/kept',
    title: 'Kept BM'
  })

  beforeEach(() => {
    vi.clearAllMocks()
    mocks.getCurrentOwnerId.mockResolvedValue(OWNER_ID)
    mocks.listAllByOwnerId.mockResolvedValue([noiseBookmark, noiseExcerpt, keptBookmark])
    mocks.softDelete.mockImplementation(async (id: string) => {
      const item = [noiseBookmark, noiseExcerpt, keptBookmark].find(row => row.id === id)
      return item ?? null
    })
    mocks.detachChromeBookmarkLink.mockResolvedValue(true)
    mocks.wipeAllChromeBookmarkChildren.mockResolvedValue(2)
    mocks.clearProbeKeyIdMap.mockResolvedValue(undefined)
    mocks.pruneProbeKeyIdMapByMemoryIds.mockResolvedValue(undefined)
    mocks.readProbeKeyIdMap.mockResolvedValue({
      version: 1,
      updatedAtIso: '2026-01-01T00:00:00.000Z',
      seedContext: null,
      entries: {}
    })
    mocks.readProbeUsersimBehaviorUrls.mockResolvedValue({
      version: 1,
      updatedAtIso: '2026-01-01T00:00:00.000Z',
      urls: []
    })
    mocks.clearProbeUsersimBehaviorUrls.mockResolvedValue(undefined)
    mocks.deleteByOwnerUrls.mockResolvedValue(0)
    mocks.ensureReadyForOwner.mockResolvedValue({ rebuilt: true })
    stubChromeBookmarkTree()
    vi.stubGlobal('chrome', {
      bookmarks: {
        getTree: mocks.getTree,
        getSubTree: mocks.getSubTree,
        removeTree: mocks.removeTree
      }
    })
  })

  it('未选任何类别时报错', async () => {
    await expect(
      cleanupProbeVault({
        noiseOrDiversity: false,
        curatedProbe: false,
        allMemory: false,
        types: 'all',
        removeProbeFolder: false,
        wipeChromeBookmarkChildren: false
      })
    ).rejects.toThrow(/须至少选择一类/)
  })

  it('dryRun 返回与计划一致的计数且零写入', async () => {
    const preview = await cleanupProbeVault({
      noiseOrDiversity: true,
      curatedProbe: false,
      allMemory: false,
      types: 'all',
      removeProbeFolder: true,
      wipeChromeBookmarkChildren: false,
      dryRun: true
    })

    expect(preview.dryRun).toBe(true)
    if (!preview.dryRun) {
      throw new Error('expected dryRun')
    }
    expect(preview.scannedCount).toBe(3)
    expect(preview.wouldPurgeBookmarkCount).toBe(1)
    expect(preview.wouldPurgeExcerptCount).toBe(1)
    expect(preview.keptCount).toBe(1)
    expect(preview.wouldPurgeBehaviorStatsCount).toBe(0)
    expect(preview.probeFolderNodeCount).toBeGreaterThan(0)
    expect(preview.bookmarkBarChildCount).toBe(2)
    expect(preview.wouldRemoveProbeFolder).toBe(true)

    expect(mocks.softDelete).not.toHaveBeenCalled()
    expect(mocks.detachChromeBookmarkLink).not.toHaveBeenCalled()
    expect(mocks.removeTree).not.toHaveBeenCalled()
    expect(mocks.wipeAllChromeBookmarkChildren).not.toHaveBeenCalled()
    expect(mocks.clearProbeKeyIdMap).not.toHaveBeenCalled()
    expect(mocks.pruneProbeKeyIdMapByMemoryIds).not.toHaveBeenCalled()
    expect(mocks.ensureReadyForOwner).not.toHaveBeenCalled()
  })

  it('执行路径 purged 计数与 dryRun 预览一致', async () => {
    const payload = {
      noiseOrDiversity: true as const,
      curatedProbe: false as const,
      allMemory: false as const,
      types: 'all' as const,
      removeProbeFolder: true,
      wipeChromeBookmarkChildren: false
    }

    const preview = await cleanupProbeVault({ ...payload, dryRun: true })
    expect(preview.dryRun).toBe(true)
    if (!preview.dryRun) {
      throw new Error('expected dryRun')
    }

    const executed = await cleanupProbeVault(payload)
    expect(executed.dryRun).toBe(false)
    if (executed.dryRun) {
      throw new Error('expected execute')
    }

    expect(executed.purgedBookmarkCount).toBe(preview.wouldPurgeBookmarkCount)
    expect(executed.purgedExcerptCount).toBe(preview.wouldPurgeExcerptCount)
    expect(executed.keptCount).toBe(preview.keptCount)
    expect(executed.scannedCount).toBe(preview.scannedCount)
    expect(executed.removedChromeProbeFolder).toBe(true)

    expect(mocks.softDelete).toHaveBeenCalled()
    expect(mocks.removeTree).toHaveBeenCalled()
    expect(mocks.wipeAllChromeBookmarkChildren).not.toHaveBeenCalled()
  })

  it('usersim 映射条目在 noiseOrDiversity 的 dryRun 计划中被纳入删除集', async () => {
    const usersimBookmark = bookmark({
      id: '22222222-2222-4222-8222-222222222201',
      url: 'https://news.example.com/real-shape',
      title: 'Real-shaped user-sim bookmark'
    })
    mocks.listAllByOwnerId.mockResolvedValue([
      noiseBookmark,
      noiseExcerpt,
      keptBookmark,
      usersimBookmark
    ])
    mocks.readProbeKeyIdMap.mockResolvedValue({
      version: 1,
      updatedAtIso: '2026-01-01T00:00:00.000Z',
      seedContext: null,
      entries: {
        'usersim:orig-sim-1': usersimBookmark.id
      }
    })

    const preview = await cleanupProbeVault({
      noiseOrDiversity: true,
      curatedProbe: false,
      allMemory: false,
      types: 'all',
      removeProbeFolder: false,
      wipeChromeBookmarkChildren: false,
      dryRun: true
    })

    expect(preview.dryRun).toBe(true)
    if (!preview.dryRun) {
      throw new Error('expected dryRun')
    }
    // 指纹噪声 1 书签 + 1 摘录 + usersim 映射 1 书签
    expect(preview.wouldPurgeBookmarkCount).toBe(2)
    expect(preview.wouldPurgeExcerptCount).toBe(1)
    expect(preview.keptCount).toBe(1)
    expect(preview.wouldPurgeBehaviorStatsCount).toBe(0)
    expect(mocks.softDelete).not.toHaveBeenCalled()
  })

  it('登记清单中的行为行在 noiseOrDiversity 的 dryRun 计划中被纳入', async () => {
    mocks.readProbeUsersimBehaviorUrls.mockResolvedValue({
      version: 1,
      updatedAtIso: '2026-01-01T00:00:00.000Z',
      urls: ['https://example.com/a', 'https://example.com/b']
    })

    const preview = await cleanupProbeVault({
      noiseOrDiversity: true,
      curatedProbe: false,
      allMemory: false,
      types: 'all',
      removeProbeFolder: false,
      wipeChromeBookmarkChildren: false,
      dryRun: true
    })

    expect(preview.dryRun).toBe(true)
    if (!preview.dryRun) {
      throw new Error('expected dryRun')
    }
    expect(preview.wouldPurgeBehaviorStatsCount).toBe(2)
    expect(mocks.deleteByOwnerUrls).not.toHaveBeenCalled()
    expect(mocks.clearProbeUsersimBehaviorUrls).not.toHaveBeenCalled()
  })
})
