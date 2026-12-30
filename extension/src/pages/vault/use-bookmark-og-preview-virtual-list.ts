/**
 * 虚拟列表可见书签行：懒加载 bkog ObjectURL，离屏回收；未终态短轮询。
 */
import { onUnmounted, shallowRef, watch, type ComputedRef } from 'vue'

import { ensureBookmarkOgPreviewEnqueue } from '@/application/memory/bookmark-og-preview-enqueue-service'
import {
  BOOKMARK_OG_PREVIEW_MAX_ABSENT_POLLS,
  BOOKMARK_OG_PREVIEW_POLL_INTERVAL_MS,
  bookmarkOgPreviewStatusNeedsPoll,
  loadBookmarkOgPreviewDisplaySnapshot
} from '@/application/memory/load-bookmark-og-preview-display'

export type BookmarkOgPreviewLoadKey = {
  ownerId: string
  memoryItemId: string
}

export function useBookmarkOgPreviewVirtualList(options: {
  loadKeys: ComputedRef<readonly BookmarkOgPreviewLoadKey[]>
}): {
  previewObjectUrlFor: (memoryItemId: string) => string | null
} {
  const urlByItemId = shallowRef<ReadonlyMap<string, string>>(new Map())
  const revokeByItemId = new Map<string, () => void>()
  const pollTimerByItemId = new Map<string, ReturnType<typeof setTimeout>>()
  const absentAttemptsByItemId = new Map<string, number>()
  let loadGeneration = 0

  function clearPoll(memoryItemId: string): void {
    const timer = pollTimerByItemId.get(memoryItemId)
    if (timer != null) {
      clearTimeout(timer)
      pollTimerByItemId.delete(memoryItemId)
    }
  }

  function revokeItem(memoryItemId: string): void {
    clearPoll(memoryItemId)
    absentAttemptsByItemId.delete(memoryItemId)
    revokeByItemId.get(memoryItemId)?.()
    revokeByItemId.delete(memoryItemId)
    if (urlByItemId.value.has(memoryItemId)) {
      const next = new Map(urlByItemId.value)
      next.delete(memoryItemId)
      urlByItemId.value = next
    }
  }

  function revokeAll(): void {
    for (const id of [...revokeByItemId.keys(), ...pollTimerByItemId.keys()]) {
      revokeItem(id)
    }
  }

  function schedulePoll(key: BookmarkOgPreviewLoadKey, gen: number): void {
    clearPoll(key.memoryItemId)
    pollTimerByItemId.set(
      key.memoryItemId,
      setTimeout(() => {
        pollTimerByItemId.delete(key.memoryItemId)
        if (gen !== loadGeneration) {
          return
        }
        if (!options.loadKeys.value.some(k => k.memoryItemId === key.memoryItemId)) {
          return
        }
        void loadOne(key, gen)
      }, BOOKMARK_OG_PREVIEW_POLL_INTERVAL_MS)
    )
  }

  async function loadOne(key: BookmarkOgPreviewLoadKey, gen: number): Promise<void> {
    try {
      const snap = await loadBookmarkOgPreviewDisplaySnapshot(key.ownerId, key.memoryItemId)
      if (
        gen !== loadGeneration ||
        !options.loadKeys.value.some(k => k.memoryItemId === key.memoryItemId)
      ) {
        snap.revokeAll()
        return
      }

      if (snap.objectUrl) {
        clearPoll(key.memoryItemId)
        absentAttemptsByItemId.delete(key.memoryItemId)
        const previousRevoke = revokeByItemId.get(key.memoryItemId)
        revokeByItemId.set(key.memoryItemId, snap.revokeAll)
        const next = new Map(urlByItemId.value)
        next.set(key.memoryItemId, snap.objectUrl)
        urlByItemId.value = next
        previousRevoke?.()
        return
      }

      snap.revokeAll()
      if (urlByItemId.value.has(key.memoryItemId)) {
        const next = new Map(urlByItemId.value)
        next.delete(key.memoryItemId)
        urlByItemId.value = next
      }
      revokeByItemId.delete(key.memoryItemId)

      const absentAttempts =
        snap.status === 'absent' ? (absentAttemptsByItemId.get(key.memoryItemId) ?? 0) + 1 : 0
      if (snap.status === 'absent') {
        absentAttemptsByItemId.set(key.memoryItemId, absentAttempts)
        // 首轮 absent：补入队（Reddit 等入库时 fetch 被拦 → 库内无 bkog）
        if (absentAttempts === 1) {
          ensureBookmarkOgPreviewEnqueue(key.ownerId, key.memoryItemId)
        }
      } else {
        absentAttemptsByItemId.delete(key.memoryItemId)
      }

      if (
        bookmarkOgPreviewStatusNeedsPoll(snap.status, {
          absentAttempts,
          maxAbsentAttempts: BOOKMARK_OG_PREVIEW_MAX_ABSENT_POLLS
        })
      ) {
        schedulePoll(key, gen)
      } else {
        clearPoll(key.memoryItemId)
      }
    } catch {
      // 静默：保持 favicon 托盘；短暂后再试一轮（限 absent 预算）
      const absentAttempts = (absentAttemptsByItemId.get(key.memoryItemId) ?? 0) + 1
      absentAttemptsByItemId.set(key.memoryItemId, absentAttempts)
      if (
        bookmarkOgPreviewStatusNeedsPoll('absent', {
          absentAttempts,
          maxAbsentAttempts: BOOKMARK_OG_PREVIEW_MAX_ABSENT_POLLS
        })
      ) {
        schedulePoll(key, gen)
      }
    }
  }

  watch(
    options.loadKeys,
    keys => {
      const visible = new Set(keys.map(k => k.memoryItemId))
      for (const id of [...revokeByItemId.keys(), ...pollTimerByItemId.keys()]) {
        if (!visible.has(id)) {
          revokeItem(id)
        }
      }

      const gen = ++loadGeneration
      for (const key of keys) {
        // 已有预览 URL：离屏前不重抓；轮询中的项由 timer 续跑
        if (revokeByItemId.has(key.memoryItemId) || pollTimerByItemId.has(key.memoryItemId)) {
          continue
        }
        void loadOne(key, gen)
      }
    },
    { flush: 'post' }
  )

  onUnmounted(() => {
    loadGeneration += 1
    revokeAll()
  })

  function previewObjectUrlFor(memoryItemId: string): string | null {
    return urlByItemId.value.get(memoryItemId) ?? null
  }

  return { previewObjectUrlFor }
}
