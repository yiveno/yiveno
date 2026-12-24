/**
 * 媒体字节上传独立队列：并发 2、alarms 续跑；严禁 memorySyncLifecycleTail。
 */

import { MEMORY_MEDIA_UPLOAD_CONCURRENCY } from '@/infrastructure/indexeddb/memory-media-types'
import {
  collectMediaUploadWork,
  pushPendingMediaRefs,
  uploadMediaVariant
} from '@/application/sync/media-byte-sync'
import {
  mapWaitResultToSignOutFlush,
  waitMediaQueuesForUserSync
} from '@/application/sync/wait-media-queues-for-sync'
import { getAccountBinding } from '@/infrastructure/identity/local-profile-service'
import { logger } from '@/infrastructure/logging/logger'

export const MEDIA_UPLOAD_ALARM_NAME = 'yiveno.media-byte-upload' as const

let running = false
let kickRequested = false
const uploadingSha256 = new Set<string>()

/** 测试：读当前上传中 sha 集。 */
export function getMediaUploadingSha256ForTests(): ReadonlySet<string> {
  return uploadingSha256
}

/** 同步状态面：当前上传中的 distinct sha。 */
export function snapshotMediaUploadingSha256(): ReadonlySet<string> {
  return uploadingSha256
}

export function resetMediaUploadQueueForTests(): void {
  running = false
  kickRequested = false
  uploadingSha256.clear()
}

export async function scheduleMediaUploadAlarm(delayMinutes = 0.5): Promise<void> {
  try {
    await chrome.alarms.create(MEDIA_UPLOAD_ALARM_NAME, {
      delayInMinutes: Math.max(0.5, delayMinutes)
    })
  } catch (error) {
    logger.warn('MemorySync', '媒体上传闹钟创建失败', {
      error: error instanceof Error ? error.message : String(error)
    })
  }
}

export function kickMediaUploadQueue(): void {
  kickRequested = true
  if (running) {
    return
  }
  running = true
  void (async () => {
    try {
      do {
        kickRequested = false
        await drainMediaUploadQueue()
      } while (kickRequested)
    } catch (error) {
      logger.error('MemorySync', '媒体上传队列异常', error)
    } finally {
      running = false
      if (kickRequested) {
        kickMediaUploadQueue()
      }
    }
  })()
}

export type FlushMediaUploadForSignOutResult = {
  syncDisabled: boolean
  privacyBlocked: boolean
  notPro: boolean
  quotaBlocked: boolean
}

/**
 * 退出「同步后清空」专用：阻塞直至当前可传队列排空（不因闹钟续跑）。
 * flush_then_keep / device_invalid **不**调用本函数（只 flush 摘录+asset，不冲刷图字节）。
 */
export async function flushMediaUploadQueueForSignOut(): Promise<FlushMediaUploadForSignOutResult> {
  const binding = await getAccountBinding()
  if (!binding) {
    return {
      syncDisabled: true,
      privacyBlocked: false,
      notPro: false,
      quotaBlocked: false
    }
  }
  const result = await waitMediaQueuesForUserSync({
    ownerId: binding.accountId,
    probeTag: 'sign_out'
  })
  return mapWaitResultToSignOutFlush(result)
}

async function drainMediaUploadQueue(): Promise<void> {
  const binding = await getAccountBinding()
  if (!binding) {
    return
  }
  const ownerId = binding.accountId
  let scheduledRetry = false
  for (;;) {
    const batch = await collectMediaUploadWork(ownerId, MEMORY_MEDIA_UPLOAD_CONCURRENCY)
    if (batch.length === 0) {
      break
    }
    await Promise.all(
      batch.map(async item => {
        uploadingSha256.add(item.sha256)
        try {
          const outcome = await uploadMediaVariant(item)
          if (outcome === 'retry') {
            scheduledRetry = true
          }
        } finally {
          uploadingSha256.delete(item.sha256)
        }
      })
    )
  }
  await pushPendingMediaRefs(ownerId)
  if (scheduledRetry) {
    await scheduleMediaUploadAlarm(0.5)
  }
}
