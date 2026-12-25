/**
 * 详情摘录媒体会话：并行加载 refs、≥2s 轮询未终态、卸载 revoke ObjectURL。
 */

import { inject, nextTick, onBeforeUnmount, ref, watch, type InjectionKey, type Ref } from 'vue'

import {
  excerptMediaSnapshotNeedsPoll,
  findExcerptMediaDisplayEntry,
  loadExcerptMediaDisplaySnapshot,
  type ExcerptMediaDisplayEntry
} from '@/application/memory/load-excerpt-media-display'
import {
  kickMediaByteDownload,
  retryExcerptMediaRef
} from '@/infrastructure/messaging/background-client'
import { logger } from '@/infrastructure/logging/logger'

/** 轮询最小间隔（毫秒）。 */
export const EXCERPT_MEDIA_POLL_INTERVAL_MS = 2_000 as const

export type ExcerptMediaSessionApi = {
  /** 当前快照条目（只读） */
  entries: Ref<readonly ExcerptMediaDisplayEntry[]>
  /** 是否仍在首轮加载 */
  loading: Ref<boolean>
  /** 正在重试/手动保存的 refId 集合 */
  pendingActionIds: Ref<ReadonlySet<string>>
  lookupByImageHref: (href: string | null | undefined) => ExcerptMediaDisplayEntry | null
  /** 失败重试或 http 手动保存 */
  requestRetry: (refId: string) => Promise<boolean>
}

export const excerptMediaSessionKey: InjectionKey<ExcerptMediaSessionApi> =
  Symbol('excerptMediaSession')

export function injectExcerptMediaSession(): ExcerptMediaSessionApi | null {
  return inject(excerptMediaSessionKey, null)
}

/**
 * 在 ExcerptMarkdownView（或 Detail）建立媒体会话。
 * ownerId / memoryItemId 为空时不读库（兼容无媒体上下文的单测挂载）。
 */
export function useExcerptMediaSession(options: {
  ownerId: Ref<string | null | undefined>
  memoryItemId: Ref<string | null | undefined>
}): ExcerptMediaSessionApi {
  const entries = ref<readonly ExcerptMediaDisplayEntry[]>([])
  const loading = ref(false)
  const pendingActionIds = ref<ReadonlySet<string>>(new Set())

  let revokeCurrent: (() => void) | null = null
  let pollTimer: ReturnType<typeof setTimeout> | null = null
  let loadGeneration = 0

  function clearPoll(): void {
    if (pollTimer != null) {
      clearTimeout(pollTimer)
      pollTimer = null
    }
  }

  function revokeAll(): void {
    if (revokeCurrent) {
      revokeCurrent()
      revokeCurrent = null
    }
  }

  function schedulePollIfNeeded(): void {
    clearPoll()
    if (!excerptMediaSnapshotNeedsPoll(entries.value)) {
      return
    }
    pollTimer = setTimeout(() => {
      void refresh({ quiet: true })
    }, EXCERPT_MEDIA_POLL_INTERVAL_MS)
  }

  async function refresh(opts?: { quiet?: boolean }): Promise<void> {
    const ownerId = options.ownerId.value?.trim() || ''
    const memoryItemId = options.memoryItemId.value?.trim() || ''
    if (!ownerId || !memoryItemId) {
      revokeAll()
      entries.value = []
      loading.value = false
      clearPoll()
      return
    }

    const gen = ++loadGeneration
    if (!opts?.quiet) {
      loading.value = true
    }

    try {
      const snapshot = await loadExcerptMediaDisplaySnapshot(ownerId, memoryItemId)
      if (gen !== loadGeneration) {
        snapshot.revokeAll()
        return
      }
      // 先挂新 URL 再 nextTick 吊销旧 URL，避免组件仍持旧 blob: 时被提前 revoke
      const previousRevoke = revokeCurrent
      revokeCurrent = snapshot.revokeAll
      entries.value = snapshot.entries
      if (previousRevoke) {
        void nextTick(() => {
          if (gen !== loadGeneration) {
            return
          }
          previousRevoke()
        })
      }
      if (
        snapshot.entries.some(e => e.status === 'cloud_pending' || e.status === 'cloud_fetching')
      ) {
        void kickMediaByteDownload({ memoryItemId })
      }
      schedulePollIfNeeded()
    } catch (error) {
      if (gen !== loadGeneration) {
        return
      }
      logger.warn('Memory', '详情媒体快照刷新失败', {
        error: error instanceof Error ? error.message : String(error)
      })
      schedulePollIfNeeded()
    } finally {
      if (gen === loadGeneration && !opts?.quiet) {
        loading.value = false
      }
    }
  }

  function lookupByImageHref(href: string | null | undefined): ExcerptMediaDisplayEntry | null {
    return findExcerptMediaDisplayEntry(entries.value, href)
  }

  async function requestRetry(refId: string): Promise<boolean> {
    if (!refId || pendingActionIds.value.has(refId)) {
      return false
    }
    const next = new Set(pendingActionIds.value)
    next.add(refId)
    pendingActionIds.value = next
    try {
      const result = await retryExcerptMediaRef({ refId })
      if (!result.ok) {
        logger.warn('Memory', '详情媒体重试失败', { refId, errorCode: result.errorCode })
        return false
      }
      // 立即刷新以反映 pending；随后轮询跟终态
      await refresh({ quiet: true })
      return true
    } catch (error) {
      logger.warn('Memory', '详情媒体重试抛错', {
        refId,
        error: error instanceof Error ? error.message : String(error)
      })
      return false
    } finally {
      const cleared = new Set(pendingActionIds.value)
      cleared.delete(refId)
      pendingActionIds.value = cleared
    }
  }

  watch(
    [options.ownerId, options.memoryItemId],
    () => {
      clearPoll()
      void refresh()
    },
    { immediate: true }
  )

  onBeforeUnmount(() => {
    loadGeneration += 1
    clearPoll()
    revokeAll()
    entries.value = []
  })

  return {
    entries,
    loading,
    pendingActionIds,
    lookupByImageHref,
    requestRetry
  }
}
