/**
 * memory_items 活条目稀疏索引键（activeUpdatedAt / activeSavedAt）存量应用层分批幂等回填编排。
 * - 按 ownerId single-flight 去重，避免并发重复扫表；
 * - 批间可选让步事件循环，避免阻塞 SW / UI 主线程；
 * - 已完成时（active_index_backfill_meta 存在）单次 O(1) meta 读直接返回。
 */

import { getCurrentOwnerId } from '@/infrastructure/identity/local-profile-service'
import { ACTIVE_INDEX_BACKFILL_BATCH_SIZE } from '@/infrastructure/indexeddb/constants'
import {
  memoryItemRepository,
  type ActiveIndexBackfillOptions,
  type ActiveIndexBackfillResult
} from '@/infrastructure/indexeddb/memory-item-repository'

export interface EnsureActiveIndexBackfillOptions {
  /** 指定 ownerId；缺省为当前 ownerId */
  ownerId?: string
  /** 单批扫描/写回上限（默认 500） */
  batchSize?: number
  /** 强制重跑（忽略 meta 完成标记；默认 false） */
  force?: boolean
  /** 批间让步事件循环（默认 true） */
  yieldBetweenBatches?: boolean
  /** 可选进度回调 */
  onBatch?: ActiveIndexBackfillOptions['onBatch']
}

const inFlightByOwner = new Map<string, Promise<ActiveIndexBackfillResult>>()

function yieldEventLoop(): Promise<void> {
  return new Promise(resolve => {
    setTimeout(resolve, 0)
  })
}

/** 确保指定 owner（默认当前 owner）已完成 memory_items 活条目稀疏索引存量回填。 */
export async function ensureMemoryItemsActiveIndexBackfill(
  options: EnsureActiveIndexBackfillOptions = {}
): Promise<ActiveIndexBackfillResult> {
  const ownerId = options.ownerId ?? (await getCurrentOwnerId())

  if (!options.force) {
    const existing = inFlightByOwner.get(ownerId)
    if (existing) {
      return existing
    }
  }

  const yieldBetweenBatches = options.yieldBetweenBatches !== false
  const task = memoryItemRepository
    .backfillActiveIndexByOwner({
      ownerId,
      batchSize: options.batchSize ?? ACTIVE_INDEX_BACKFILL_BATCH_SIZE,
      ...(options.force != null ? { force: options.force } : {}),
      onBatch: async progress => {
        if (options.onBatch) {
          await options.onBatch(progress)
        }
        if (yieldBetweenBatches && !progress.done) {
          await yieldEventLoop()
        }
      }
    })
    .finally(() => {
      if (inFlightByOwner.get(ownerId) === task) {
        inFlightByOwner.delete(ownerId)
      }
    })

  inFlightByOwner.set(ownerId, task)
  return task
}
