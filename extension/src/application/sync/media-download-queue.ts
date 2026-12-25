/**
 * 媒体云字节下拉独立队列（G）；与源站 excerpt-media-queue / 上传队列解耦。
 */

import { MEMORY_MEDIA_CLOUD_DOWNLOAD_CONCURRENCY } from '@/infrastructure/indexeddb/memory-media-types'
import { memoryMediaRepository } from '@/infrastructure/indexeddb/memory-media-repository'
import { downloadCloudMediaRef } from '@/application/sync/media-byte-download'
import { clearExcerptMediaRepairInventoryCache } from '@/infrastructure/storage/excerpt-media-repair-inventory-cache'
import { logger } from '@/infrastructure/logging/logger'

export const MEDIA_DOWNLOAD_ALARM_NAME = 'yiveno.media-byte-download' as const

let running = false
let kickRequested = false
let priorityMemoryItemId: string | null = null

export async function scheduleMediaDownloadAlarm(delayMinutes = 0.5): Promise<void> {
  try {
    await chrome.alarms.create(MEDIA_DOWNLOAD_ALARM_NAME, {
      delayInMinutes: Math.max(0.5, delayMinutes)
    })
  } catch (error) {
    logger.warn('MemorySync', '媒体下拉闹钟创建失败', {
      error: error instanceof Error ? error.message : String(error)
    })
  }
}

export function kickMediaDownloadQueue(options?: { memoryItemId?: string }): void {
  if (options?.memoryItemId) {
    priorityMemoryItemId = options.memoryItemId
  }
  kickRequested = true
  if (running) {
    return
  }
  running = true
  void (async () => {
    try {
      do {
        kickRequested = false
        const priorityId = priorityMemoryItemId
        priorityMemoryItemId = null
        await drainMediaDownloadQueue(priorityId)
      } while (kickRequested)
    } catch (error) {
      logger.error('MemorySync', '媒体下拉队列异常', error)
    } finally {
      running = false
      if (kickRequested) {
        kickMediaDownloadQueue()
      }
    }
  })()
}

async function drainMediaDownloadQueue(priorityMemoryItemId: string | null): Promise<void> {
  let scheduledRetry = false
  let drainedWork = false
  const priority = priorityMemoryItemId != null ? new Set([priorityMemoryItemId]) : undefined
  // 回收卡死的 cloud_fetching（门禁软退 / SW 中断）；再认领 cloud_pending
  try {
    const staleBefore = new Date().toISOString()
    const reset = await memoryMediaRepository.resetStaleFetchingToPending(staleBefore)
    if (reset > 0) {
      logger.info('MemorySync', '媒体下拉：stale cloud_fetching 已复位', { reset })
    }
  } catch (error) {
    logger.warn('MemorySync', '媒体下拉：复位 stale cloud_fetching 失败', {
      error: error instanceof Error ? error.message : String(error)
    })
  }
  for (;;) {
    const batch = await memoryMediaRepository.claimCloudPendingRefs(
      MEMORY_MEDIA_CLOUD_DOWNLOAD_CONCURRENCY,
      priority ? { priorityMemoryItemIds: priority } : undefined
    )
    if (batch.length === 0) {
      break
    }
    drainedWork = true
    await Promise.all(
      batch.map(async ref => {
        const outcome = await downloadCloudMediaRef(ref)
        if (outcome === 'retry') {
          scheduledRetry = true
        }
      })
    )
  }
  // 实际下拉过后清盘点缓存 → Vault 修复条经 session onChanged 重探（不靠固定延时）
  if (drainedWork) {
    try {
      await clearExcerptMediaRepairInventoryCache()
    } catch (error) {
      logger.warn('MemorySync', '媒体下拉排空后清修复盘点缓存失败', {
        error: error instanceof Error ? error.message : String(error)
      })
    }
  }
  if (scheduledRetry) {
    await scheduleMediaDownloadAlarm(0.5)
  }
}
