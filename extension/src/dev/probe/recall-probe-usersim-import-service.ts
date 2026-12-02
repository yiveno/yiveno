/**
 * DEV：导入 user-sim 可见包（memory-items + 可选 behavior-stats）到当前库。
 * 登记 usersim:<原id> → 新 MemoryItem id，供清理联动；不调 LLM enrichment；不建 Chrome 书签。
 */

import {
  normalizeUserSimBehaviorStats,
  normalizeUserSimVisibleItems,
  type UserSimNormalizedClues,
  type UserSimNormalizedMemoryItem
} from '@yiveno/probe'
import type { CaptureEntry } from '@/core/memory/capture-entry'
import type { MemoryClues } from '@/core/memory/clues'
import { MemoryItemSchema, type MemoryItem } from '@/core/memory/memory-item'
import {
  getCurrentOwnerId,
  getOrCreateLocalProfile
} from '@/infrastructure/identity/local-profile-service'
import { behaviorStatsRepository } from '@/infrastructure/indexeddb/behavior-stats-repository'
import { MEMORY_ITEM_BULK_IMPORT_BATCH_SIZE } from '@/infrastructure/indexeddb/constants'
import { keywordIndexRepository } from '@/infrastructure/indexeddb/keyword-index-repository'
import { memoryItemRepository } from '@/infrastructure/indexeddb/memory-item-repository'
import { flowFail, flowOk, flowStart } from '@/infrastructure/logging/flow-log'
import { logger } from '@/infrastructure/logging/logger'
import { readProbeKeyIdMap, writeProbeKeyIdMap } from '@/dev/probe/probe-key-id-map-storage'
import { mergeProbeUsersimBehaviorUrls } from '@/dev/probe/probe-usersim-behavior-urls-storage'

/** usersim 映射键前缀（清理 / 断言分层共用）。 */
export const USERSIM_PROBE_KEY_PREFIX = 'usersim:' as const

export type UserSimImportPayload = {
  memoryItems: unknown
  behaviorStats?: unknown
}

export type UserSimImportResult = {
  importedBookmarks: number
  importedExcerpts: number
  skippedDeleted: number
  skippedExisting: number
  mappedAdded: number
  behaviorStatsImported: number
  behaviorStatsSkipped: number
}

function yieldToEventLoop(): Promise<void> {
  return new Promise(resolve => {
    setTimeout(resolve, 0)
  })
}

function usersimMapKey(originalId: string): string {
  return `${USERSIM_PROBE_KEY_PREFIX}${originalId}`
}

const CAPTURE_ENTRIES = new Set<string>([
  'popup',
  'context_menu',
  'selection_toolbar',
  'omnibox',
  'shortcut',
  'sync',
  'import',
  'getting_started',
  'region_capture'
])

/** 将归一化 clues 转为产品 MemoryClues（校验 captureEntry 闭集）。 */
function toMemoryClues(clues: UserSimNormalizedClues): MemoryClues {
  const captureEntry =
    clues.captureEntry !== undefined && CAPTURE_ENTRIES.has(clues.captureEntry)
      ? (clues.captureEntry as CaptureEntry)
      : undefined

  return {
    keywords: clues.keywords,
    entities: clues.entities,
    tags: clues.tags,
    openCount: clues.openCount,
    settledCount: clues.settledCount,
    dismissCount: clues.dismissCount,
    ...(clues.title !== undefined ? { title: clues.title } : {}),
    ...(clues.textExcerpt !== undefined ? { textExcerpt: clues.textExcerpt } : {}),
    ...(clues.summary !== undefined ? { summary: clues.summary } : {}),
    ...(clues.embedding !== undefined ? { embedding: clues.embedding } : {}),
    ...(clues.embeddingModel !== undefined ? { embeddingModel: clues.embeddingModel } : {}),
    ...(clues.embeddingDim !== undefined ? { embeddingDim: clues.embeddingDim } : {}),
    ...(clues.sourceUrl !== undefined ? { sourceUrl: clues.sourceUrl } : {}),
    ...(clues.domain !== undefined ? { domain: clues.domain } : {}),
    ...(captureEntry !== undefined ? { captureEntry } : {}),
    ...(clues.lastOpenedAt !== undefined ? { lastOpenedAt: clues.lastOpenedAt } : {}),
    ...(clues.lastSettledAt !== undefined ? { lastSettledAt: clues.lastSettledAt } : {}),
    ...(clues.lastDismissedAt !== undefined ? { lastDismissedAt: clues.lastDismissedAt } : {}),
    ...(clues.note !== undefined ? { note: clues.note } : {})
  }
}

function toMemoryItem(
  item: UserSimNormalizedMemoryItem,
  ownerId: string,
  sourceLocalProfileId: string
): MemoryItem {
  const id = crypto.randomUUID()
  const base = {
    id,
    ownerId,
    sourceLocalProfileId,
    clues: toMemoryClues(item.clues),
    createdAt: item.createdAt,
    updatedAt: item.updatedAt,
    deletedAt: null as null
  }
  if (item.type === 'bookmark') {
    return MemoryItemSchema.parse({
      ...base,
      type: 'bookmark',
      payload: item.payload
    })
  }
  return MemoryItemSchema.parse({
    ...base,
    type: 'text_excerpt',
    payload: item.payload
  })
}

/**
 * 导入 user-sim 可见包到当前 owner 库。
 * 幂等：映射中已有 usersim:<原id> 则跳过；校验失败整批不写。
 */
export async function importUserSimVisiblePackage(
  payload: UserSimImportPayload
): Promise<UserSimImportResult> {
  if (!import.meta.env.DEV) {
    throw new Error('importUserSimVisiblePackage 仅允许 DEV 构建')
  }

  const startedAt = flowStart('DevProbe', '导入 user-sim 可见包', {})

  try {
    // 先整批校验；失败不写任何条目
    const normalized = normalizeUserSimVisibleItems(payload.memoryItems)
    const behaviorRows =
      payload.behaviorStats === undefined
        ? null
        : normalizeUserSimBehaviorStats(payload.behaviorStats)

    if (behaviorRows !== null) {
      // 既有行为统计存储：找不到则整批报错（不新造、不静默丢弃）
      if (
        typeof behaviorStatsRepository?.upsertMany !== 'function' ||
        typeof behaviorStatsRepository?.ensureReady !== 'function'
      ) {
        throw new Error('未找到 behaviorStatsRepository，无法导入 behavior-stats')
      }
    }

    const [ownerId, profile, mapStore] = await Promise.all([
      getCurrentOwnerId(),
      getOrCreateLocalProfile(),
      readProbeKeyIdMap()
    ])

    const toWrite: Array<{ originalId: string; item: MemoryItem }> = []
    let skippedExisting = 0
    let importedBookmarks = 0
    let importedExcerpts = 0

    for (const row of normalized.items) {
      const mapKey = usersimMapKey(row.id)
      if (mapStore.entries[mapKey]) {
        skippedExisting += 1
        continue
      }
      const item = toMemoryItem(row, ownerId, profile.localProfileId)
      toWrite.push({ originalId: row.id, item })
      if (item.type === 'bookmark') {
        importedBookmarks += 1
      } else {
        importedExcerpts += 1
      }
    }

    const batchSize = MEMORY_ITEM_BULK_IMPORT_BATCH_SIZE
    for (let offset = 0; offset < toWrite.length; offset += batchSize) {
      const chunk = toWrite.slice(offset, offset + batchSize)
      await memoryItemRepository.putMany(chunk.map(entry => entry.item))
      logger.info('DevProbe', 'user-sim 可见条目批写入', {
        written: Math.min(offset + chunk.length, toWrite.length),
        total: toWrite.length
      })
      await yieldToEventLoop()
    }

    let behaviorStatsImported = 0
    let behaviorStatsSkipped = 0
    if (behaviorRows !== null) {
      await behaviorStatsRepository.ensureReady()
      // 逐条 upsert：收集成功写入的规范化 URL，供清理清单登记
      const writtenUrls: string[] = []
      for (const row of behaviorRows) {
        try {
          const written = await behaviorStatsRepository.upsert({
            ownerId,
            url: row.url,
            visitCount: row.visitCount,
            lastVisitTime: row.lastVisitTime,
            totalDwellMs: row.totalDwellMs
          })
          if (written) {
            behaviorStatsImported += 1
            writtenUrls.push(written.url)
          } else {
            behaviorStatsSkipped += 1
          }
        } catch (error) {
          behaviorStatsSkipped += 1
          logger.warn('DevProbe', 'user-sim 行为统计单条写入失败，已跳过', {
            urlPreview: row.url.slice(0, 80),
            error: error instanceof Error ? error.message : String(error)
          })
        }
      }
      if (writtenUrls.length > 0) {
        await mergeProbeUsersimBehaviorUrls(writtenUrls)
      }
    }

    const mappedEntries: Record<string, string> = {}
    for (const entry of toWrite) {
      mappedEntries[usersimMapKey(entry.originalId)] = entry.item.id
    }
    const nextMap = {
      version: 1 as const,
      updatedAtIso: new Date().toISOString(),
      seedContext: mapStore.seedContext,
      entries: {
        ...mapStore.entries,
        ...mappedEntries
      }
    }
    await writeProbeKeyIdMap(nextMap)

    await keywordIndexRepository.ensureReadyForOwner(ownerId)

    const result: UserSimImportResult = {
      importedBookmarks,
      importedExcerpts,
      skippedDeleted: normalized.skippedDeleted,
      skippedExisting,
      mappedAdded: Object.keys(mappedEntries).length,
      behaviorStatsImported,
      behaviorStatsSkipped
    }
    flowOk('DevProbe', '导入 user-sim 可见包', startedAt, result)
    return result
  } catch (error) {
    flowFail('DevProbe', '导入 user-sim 可见包', startedAt, error)
    throw error
  }
}
