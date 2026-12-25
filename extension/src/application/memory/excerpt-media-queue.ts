/**
 * 摘录媒体 SW 队列：并发 2、状态持久在 refs、重启续跑、alarm 唤醒。
 */

import {
  MEMORY_MEDIA_FETCH_CONCURRENCY,
  MEMORY_MEDIA_RETRY_MAX_EXTRA
} from '@/infrastructure/indexeddb/memory-media-types'
import { memoryMediaRepository } from '@/infrastructure/indexeddb/memory-media-repository'
import {
  nextRetryIsoForExcerptMedia,
  processExcerptMediaRef
} from '@/application/memory/excerpt-media-process-ref'
import { notifyExcerptMediaRepairJobAfterRefProcessed } from '@/application/memory/excerpt-media-repair-job-progress'
import { recoverPendingCaptureNotes } from '@/application/memory/recover-pending-capture-notes'
import { kickMediaUploadQueue } from '@/application/sync/media-upload-queue'
import { clearExcerptMediaRepairInventoryCache } from '@/infrastructure/storage/excerpt-media-repair-inventory-cache'
import { logger } from '@/infrastructure/logging/logger'

/** chrome.alarms 名：短延迟续跑媒体队列。 */
export const EXCERPT_MEDIA_FETCH_ALARM_NAME = 'yiveno.excerpt-media-fetch' as const

let running = false
let kickRequested = false

/** 测试：重置内存跑锁。 */
export function resetExcerptMediaQueueForTests(): void {
  running = false
  kickRequested = false
}

/** fetching 卡住阈值：超过此时长视为 stale（SW 杀进程）。 */
const STALE_FETCHING_MS = 2 * 60 * 1000

/**
 * 调度续跑闹钟（最短 30s；chrome.alarms 自 Chrome 120 起 delay 粒度 30s）。
 * `delayMinutes` 可注入更长退避。
 */
export async function scheduleExcerptMediaFetchAlarm(delayMinutes = 0.5): Promise<void> {
  try {
    await chrome.alarms.create(EXCERPT_MEDIA_FETCH_ALARM_NAME, {
      delayInMinutes: Math.max(0.5, delayMinutes)
    })
  } catch (error) {
    logger.warn('Memory', '媒体队列闹钟创建失败', {
      error: error instanceof Error ? error.message : String(error)
    })
  }
}

/** SW 启动：重置 stale fetching 并踢队列；顺带恢复半写附注。 */
export async function recoverExcerptMediaQueueOnStartup(): Promise<void> {
  try {
    await recoverPendingCaptureNotes()
  } catch (error) {
    logger.warn('Memory', '半写附注启动恢复失败', {
      error: error instanceof Error ? error.message : String(error)
    })
  }
  const staleBefore = new Date(Date.now() - STALE_FETCHING_MS).toISOString()
  try {
    const reset = await memoryMediaRepository.resetStaleFetchingToPending(staleBefore)
    if (reset > 0) {
      logger.info('Memory', '媒体队列：stale fetching 已复位', { reset })
    }
  } catch (error) {
    logger.warn('Memory', '媒体队列：复位 stale fetching 失败', {
      error: error instanceof Error ? error.message : String(error)
    })
  }
  void kickExcerptMediaQueue()
}

/**
 * 踢队列（fire-and-forget）。可重入：跑中再踢会在本轮结束后再跑一轮。
 */
export function kickExcerptMediaQueue(options?: { fetchImpl?: typeof fetch }): void {
  kickRequested = true
  if (running) {
    return
  }
  running = true
  void (async () => {
    try {
      do {
        kickRequested = false
        await drainExcerptMediaQueue(options)
      } while (kickRequested)
    } catch (error) {
      logger.error('Memory', '媒体队列异常', error)
    } finally {
      running = false
      if (kickRequested) {
        kickExcerptMediaQueue(options)
      }
    }
  })()
}

async function drainExcerptMediaQueue(options?: { fetchImpl?: typeof fetch }): Promise<void> {
  let scheduledRetry = false
  for (;;) {
    const batch = await memoryMediaRepository.claimPendingRefs(MEMORY_MEDIA_FETCH_CONCURRENCY)
    if (batch.length === 0) {
      break
    }
    logger.info('Memory', '媒体队列认领', { count: batch.length })
    await Promise.all(
      batch.map(async ref => {
        try {
          // http 仅能经用户手动 requeue 进入 pending；认领后放行抓取
          let allowHttp = false
          try {
            allowHttp = new URL(ref.sourceUrl).protocol === 'http:'
          } catch {
            allowHttp = false
          }
          const result = await processExcerptMediaRef(ref, { ...options, allowHttp })
          if (result.outcome === 'failed') {
            const latest = await memoryMediaRepository.getRef(ref.id)
            if (latest?.nextRetryAt) {
              scheduledRetry = true
            } else if (
              latest &&
              latest.attemptCount <= MEMORY_MEDIA_RETRY_MAX_EXTRA + 1 &&
              latest.failureCode === 'network_retryable'
            ) {
              scheduledRetry = true
            }
          }
          logger.info('Memory', '媒体 ref 处理完成', result)
          if (result.outcome === 'ready') {
            kickMediaUploadQueue()
          }
        } catch (error) {
          logger.error('Memory', '媒体 ref 处理抛错', {
            refId: ref.id,
            error: error instanceof Error ? error.message : String(error)
          })
          // 有界重试：沿用 P0-23 nextRetryIso（5s/20s）；耗尽 nextRetryAt=null 终态 failed
          const retryAt = nextRetryIsoForExcerptMedia(ref.attemptCount)
          await memoryMediaRepository.markRefFailed({
            refId: ref.id,
            failureCode: 'network_retryable',
            nextRetryAt: retryAt
          })
          if (retryAt) {
            scheduledRetry = true
          }
        } finally {
          try {
            await clearExcerptMediaRepairInventoryCache()
          } catch (cacheError) {
            logger.warn('Memory', '摘录媒体盘点缓存清理失败', {
              refId: ref.id,
              error: cacheError instanceof Error ? cacheError.message : String(cacheError)
            })
          }
          try {
            await notifyExcerptMediaRepairJobAfterRefProcessed()
          } catch (notifyError) {
            logger.warn('Memory', '一键修复 job 进度推进失败', {
              refId: ref.id,
              error: notifyError instanceof Error ? notifyError.message : String(notifyError)
            })
          }
        }
      })
    )
  }
  if (scheduledRetry) {
    await scheduleExcerptMediaFetchAlarm(0.5)
  }
}
