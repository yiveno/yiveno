/**
 * DEV：按选项批量清理探针 / Memory（写入测试数据的对偶）。
 * 仅 import.meta.env.DEV。
 */

import { RECALL_PROBE_PERSONA_ORDER, resolveProbeCorpora } from '@yiveno/probe'
import type { ProbeCleanupPayload } from '@/core/messaging/debug-messages'
import {
  clearProbeKeyIdMap,
  pruneProbeKeyIdMapByMemoryIds,
  readProbeKeyIdMap
} from '@/infrastructure/debug/probe/probe-key-id-map-storage'
import {
  clearProbeUsersimBehaviorUrls,
  readProbeUsersimBehaviorUrls
} from '@/infrastructure/debug/probe/probe-usersim-behavior-urls-storage'
import {
  isCuratedProbeItem,
  isProbeNoiseOrDiversityItem
} from '@/infrastructure/debug/probe/recall-probe-purge-classify'
import {
  listProbeSeedChromeFolderTitles,
  wipeAllChromeBookmarkChildren
} from '@/infrastructure/debug/probe/recall-probe-seed-service'
import type { MemoryItem } from '@/core/memory/memory-item'
import {
  readChromeBookmarkSubTree,
  readChromeBookmarkTree,
  removeChromeBookmarkTree
} from '@/infrastructure/browser/chrome-bookmark-reader'
import { getCurrentOwnerId } from '@/infrastructure/identity/local-profile-service'
import { behaviorStatsRepository } from '@/infrastructure/indexeddb/behavior-stats-repository'
import { keywordIndexRepository } from '@/infrastructure/indexeddb/keyword-index-repository'
import { memoryItemRepository } from '@/infrastructure/indexeddb/memory-item-repository'
import { flowFail, flowOk, flowStart } from '@/infrastructure/logging/flow-log'
import { logger } from '@/infrastructure/logging/logger'

/** 收集书签树下全部节点 id（含文件夹）。 */
async function collectBookmarkSubtreeIds(rootId: string): Promise<Set<string>> {
  const subtree = await readChromeBookmarkSubTree(rootId)
  const ids = new Set<string>()
  const walk = (nodes: chrome.bookmarks.BookmarkTreeNode[]): void => {
    for (const node of nodes) {
      ids.add(node.id)
      if (node.children?.length) {
        walk(node.children)
      }
    }
  }
  walk(subtree)
  return ids
}

/**
 * 查找书签栏下种库相关文件夹（真实主题夹 + 历史「Yiveno Probe」沙盒夹）。
 */
async function findProbeSeedFolderIds(): Promise<string[]> {
  const tree = await readChromeBookmarkTree()
  const bar = tree[0]?.children?.[0]
  if (!bar) {
    return []
  }
  const titles = new Set(listProbeSeedChromeFolderTitles())
  return (bar.children ?? [])
    .filter(node => !node.url && titles.has(node.title))
    .map(node => node.id)
}

/** 书签栏顶层子项数（含真实书签；供 wipe 预览警告）。 */
async function countBookmarkBarChildren(): Promise<number> {
  const tree = await readChromeBookmarkTree()
  const bar = tree[0]?.children?.[0]
  return bar?.children?.length ?? 0
}

/** 全部画像精选书签/摘录 URL（清理精选层用）。 */
export function buildCuratedProbeUrlSet(): Set<string> {
  const urls = new Set<string>()
  for (const corpus of resolveProbeCorpora([...RECALL_PROBE_PERSONA_ORDER])) {
    for (const bookmark of corpus.bookmarks) {
      urls.add(bookmark.url)
    }
    for (const excerpt of corpus.excerpts) {
      urls.add(excerpt.sourceUrl)
    }
  }
  return urls
}

function matchesTypeFilter(item: MemoryItem, types: ProbeCleanupPayload['types']): boolean {
  if (types === 'all') {
    return true
  }
  if (types === 'bookmark') {
    return item.type === 'bookmark'
  }
  return item.type === 'text_excerpt'
}

/** 预览与执行共用的清理计划（选中集合 + 计数；无写入）。 */
export type ProbeCleanupPlan = {
  scannedCount: number
  toPurge: MemoryItem[]
  toKeep: MemoryItem[]
  wouldPurgeBookmarkCount: number
  wouldPurgeExcerptCount: number
  keptCount: number
  seedFolderIds: string[]
  seedSubtreeIds: Set<string>
  probeFolderNodeCount: number
  bookmarkBarChildCount: number
  wouldRemoveProbeFolder: boolean
  /** noiseOrDiversity：user-sim 行为统计 URL 清单（将删行并清空清单） */
  usersimBehaviorUrls: string[]
  wouldPurgeBehaviorStatsCount: number
}

/**
 * 按 payload 计算清理计划：选中集合、按类型计数、保留数、种库文件夹节点与书签栏顶层子项。
 * 预览（dryRun）与执行必须调用本函数，禁止另写一份过滤逻辑。
 */
export async function buildProbeCleanupPlan(
  payload: ProbeCleanupPayload
): Promise<ProbeCleanupPlan> {
  if (!payload.allMemory && !payload.noiseOrDiversity && !payload.curatedProbe) {
    throw new Error('须至少选择一类：半仿真与干扰、手写精选测试条目或整库')
  }

  const ownerId = await getCurrentOwnerId()
  const allItems = await memoryItemRepository.listAllByOwnerId(ownerId)
  const activeItems = allItems.filter(item => item.deletedAt == null)

  const seedFolderIds = await findProbeSeedFolderIds()
  const seedSubtreeIds = new Set<string>()
  for (const folderId of seedFolderIds) {
    const ids = await collectBookmarkSubtreeIds(folderId)
    for (const id of ids) {
      seedSubtreeIds.add(id)
    }
  }
  const curatedUrls = buildCuratedProbeUrlSet()
  const bookmarkBarChildCount = await countBookmarkBarChildren()

  // noiseOrDiversity：指纹命中 + usersim: 映射登记条目一并纳入
  const usersimMappedIds = new Set<string>()
  let usersimBehaviorUrls: string[] = []
  if (payload.noiseOrDiversity) {
    if (!payload.allMemory) {
      const mapStore = await readProbeKeyIdMap()
      for (const [key, memoryId] of Object.entries(mapStore.entries)) {
        if (key.startsWith('usersim:')) {
          usersimMappedIds.add(memoryId)
        }
      }
    }
    const behaviorStore = await readProbeUsersimBehaviorUrls()
    usersimBehaviorUrls = [...behaviorStore.urls]
  }

  const toPurge = activeItems.filter(item => {
    if (!matchesTypeFilter(item, payload.types)) {
      return false
    }
    if (payload.allMemory) {
      return true
    }
    if (
      payload.noiseOrDiversity &&
      (isProbeNoiseOrDiversityItem(item) || usersimMappedIds.has(item.id))
    ) {
      return true
    }
    if (
      payload.curatedProbe &&
      isCuratedProbeItem(item, {
        curatedUrls,
        probeChromeIds: seedSubtreeIds
      })
    ) {
      return true
    }
    return false
  })

  const purgeIds = new Set(toPurge.map(item => item.id))
  const toKeep = activeItems.filter(item => !purgeIds.has(item.id))

  let wouldPurgeBookmarkCount = 0
  let wouldPurgeExcerptCount = 0
  for (const item of toPurge) {
    if (item.type === 'text_excerpt') {
      wouldPurgeExcerptCount += 1
    } else {
      wouldPurgeBookmarkCount += 1
    }
  }

  // 与执行路径一致：wipe 开启时走清空子树，不单独 removeTree 种库夹
  const wouldRemoveProbeFolder =
    payload.removeProbeFolder === true &&
    payload.wipeChromeBookmarkChildren !== true &&
    seedFolderIds.length > 0

  return {
    scannedCount: activeItems.length,
    toPurge,
    toKeep,
    wouldPurgeBookmarkCount,
    wouldPurgeExcerptCount,
    keptCount: toKeep.length,
    seedFolderIds,
    seedSubtreeIds,
    probeFolderNodeCount: seedSubtreeIds.size,
    bookmarkBarChildCount,
    wouldRemoveProbeFolder,
    usersimBehaviorUrls,
    wouldPurgeBehaviorStatsCount: usersimBehaviorUrls.length
  }
}

/** dryRun 预览结果：只含计划计数，零写入。 */
export type ProbeCleanupDryRunResult = {
  dryRun: true
  scannedCount: number
  wouldPurgeBookmarkCount: number
  wouldPurgeExcerptCount: number
  keptCount: number
  probeFolderNodeCount: number
  bookmarkBarChildCount: number
  wouldRemoveProbeFolder: boolean
  wouldPurgeBehaviorStatsCount: number
}

/** 实际执行结果（既有字段 + dryRun: false）。 */
export type ProbeCleanupExecuteResult = {
  dryRun: false
  scannedCount: number
  purgedExcerptCount: number
  purgedBookmarkCount: number
  keptCount: number
  removedChromeProbeFolder: boolean
  removedChromeBookmarkNodes: number
  wipedChromeFolders: number
  clearedAllMemory: boolean
  indexRebuilt: boolean
  purgedBehaviorStatsCount: number
}

export type ProbeCleanupResult = ProbeCleanupDryRunResult | ProbeCleanupExecuteResult

/**
 * 按 payload 批量 soft-delete；可选移除种库主题文件夹或清空书签栏子树。
 * dryRun=true 时只返回计划计数，零写入。
 */
export async function cleanupProbeVault(payload: ProbeCleanupPayload): Promise<ProbeCleanupResult> {
  if (!import.meta.env.DEV) {
    throw new Error('cleanupProbeVault 仅允许 DEV 构建')
  }

  const startedAt = flowStart('DevProbe', '批量清理', {
    allMemory: payload.allMemory,
    noiseOrDiversity: payload.noiseOrDiversity,
    curatedProbe: payload.curatedProbe,
    types: payload.types,
    dryRun: payload.dryRun === true
  })

  try {
    const plan = await buildProbeCleanupPlan(payload)

    if (payload.dryRun === true) {
      const dryResult: ProbeCleanupDryRunResult = {
        dryRun: true,
        scannedCount: plan.scannedCount,
        wouldPurgeBookmarkCount: plan.wouldPurgeBookmarkCount,
        wouldPurgeExcerptCount: plan.wouldPurgeExcerptCount,
        keptCount: plan.keptCount,
        probeFolderNodeCount: plan.probeFolderNodeCount,
        bookmarkBarChildCount: plan.bookmarkBarChildCount,
        wouldRemoveProbeFolder: plan.wouldRemoveProbeFolder,
        wouldPurgeBehaviorStatsCount: plan.wouldPurgeBehaviorStatsCount
      }
      flowOk('DevProbe', '批量清理', startedAt, dryResult)
      return dryResult
    }

    const { toPurge, toKeep, seedFolderIds, seedSubtreeIds, usersimBehaviorUrls } = plan
    const purgeIds = new Set(toPurge.map(item => item.id))

    // 删文件夹前：保留的书签若仍挂在种库主题夹内，先断链，避免 sync 软删
    let detached = 0
    if (
      seedFolderIds.length > 0 &&
      (payload.removeProbeFolder || payload.wipeChromeBookmarkChildren)
    ) {
      for (const item of toKeep) {
        if (item.type !== 'bookmark') {
          continue
        }
        const chromeBookmarkId = item.payload.chromeBookmarkId?.trim()
        if (!chromeBookmarkId || !seedSubtreeIds.has(chromeBookmarkId)) {
          continue
        }
        const updated = await memoryItemRepository.detachChromeBookmarkLink(item.id)
        if (updated) {
          detached += 1
        }
      }
    }

    let purgedExcerptCount = 0
    let purgedBookmarkCount = 0
    for (const item of toPurge) {
      const deleted = await memoryItemRepository.softDelete(item.id)
      if (!deleted) {
        continue
      }
      if (deleted.type === 'text_excerpt') {
        purgedExcerptCount += 1
      } else {
        purgedBookmarkCount += 1
      }
    }

    let removedChromeProbeFolder = false
    let removedChromeBookmarkNodes = 0
    let wipedChromeFolders = 0

    if (payload.wipeChromeBookmarkChildren) {
      wipedChromeFolders = await wipeAllChromeBookmarkChildren()
      logger.info('DevProbe', '已清空 Chrome 书签栏子树', { wipedChromeFolders })
    } else if (payload.removeProbeFolder && seedFolderIds.length > 0) {
      removedChromeBookmarkNodes = seedSubtreeIds.size
      for (const folderId of seedFolderIds) {
        await removeChromeBookmarkTree(folderId)
      }
      removedChromeProbeFolder = true
      logger.info('DevProbe', '已移除种库主题文件夹（含历史 Yiveno Probe）', {
        folderCount: seedFolderIds.length,
        removedChromeBookmarkNodes,
        detached
      })
    }

    if (payload.allMemory) {
      await clearProbeKeyIdMap()
    } else {
      await pruneProbeKeyIdMapByMemoryIds(purgeIds)
    }

    const ownerId = await getCurrentOwnerId()
    let purgedBehaviorStatsCount = 0
    if (payload.noiseOrDiversity && usersimBehaviorUrls.length > 0) {
      purgedBehaviorStatsCount = await behaviorStatsRepository.deleteByOwnerUrls(
        ownerId,
        usersimBehaviorUrls
      )
      await clearProbeUsersimBehaviorUrls()
      logger.info('DevProbe', '已清理 user-sim 行为统计行并清空清单', {
        requested: usersimBehaviorUrls.length,
        purgedBehaviorStatsCount
      })
    } else if (payload.noiseOrDiversity) {
      // 清单为空仍清空键，避免残留空壳
      await clearProbeUsersimBehaviorUrls()
    }

    const indexReady = await keywordIndexRepository.ensureReadyForOwner(ownerId)

    const result: ProbeCleanupExecuteResult = {
      dryRun: false,
      scannedCount: plan.scannedCount,
      purgedExcerptCount,
      purgedBookmarkCount,
      keptCount: plan.keptCount,
      removedChromeProbeFolder,
      removedChromeBookmarkNodes,
      wipedChromeFolders,
      clearedAllMemory: payload.allMemory,
      indexRebuilt: indexReady.rebuilt,
      purgedBehaviorStatsCount
    }

    flowOk('DevProbe', '批量清理', startedAt, result)
    return result
  } catch (error) {
    flowFail('DevProbe', '批量清理', startedAt, error)
    throw error
  }
}
