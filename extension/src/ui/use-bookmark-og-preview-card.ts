/**
 * 单卡书签 bkog：挂载读图，卸载 revoke；未终态短轮询（Recall / 无虚拟列表托管时）。
 */
import { onUnmounted, ref, watch, type Ref } from 'vue'

import { ensureBookmarkOgPreviewEnqueue } from '@/application/memory/bookmark-og-preview-enqueue-service'
import {
  BOOKMARK_OG_PREVIEW_MAX_ABSENT_POLLS,
  BOOKMARK_OG_PREVIEW_POLL_INTERVAL_MS,
  bookmarkOgPreviewStatusNeedsPoll,
  loadBookmarkOgPreviewDisplaySnapshot
} from '@/application/memory/load-bookmark-og-preview-display'

export function useBookmarkOgPreviewCard(options: {
  enabled: Ref<boolean>
  ownerId: Ref<string | null | undefined>
  memoryItemId: Ref<string | null | undefined>
}): Ref<string | null> {
  const previewObjectUrl = ref<string | null>(null)
  let revokeCurrent: (() => void) | null = null
  let pollTimer: ReturnType<typeof setTimeout> | null = null
  let absentAttempts = 0
  let generation = 0

  function clearPoll(): void {
    if (pollTimer != null) {
      clearTimeout(pollTimer)
      pollTimer = null
    }
  }

  function revoke(): void {
    clearPoll()
    revokeCurrent?.()
    revokeCurrent = null
    previewObjectUrl.value = null
  }

  function schedulePoll(gen: number): void {
    clearPoll()
    pollTimer = setTimeout(() => {
      pollTimer = null
      if (gen !== generation) {
        return
      }
      void loadOnce(gen)
    }, BOOKMARK_OG_PREVIEW_POLL_INTERVAL_MS)
  }

  async function loadOnce(gen: number): Promise<void> {
    const ownerId = options.ownerId.value?.trim() || ''
    const memoryItemId = options.memoryItemId.value?.trim() || ''
    if (!options.enabled.value || !ownerId || !memoryItemId) {
      return
    }
    try {
      const snap = await loadBookmarkOgPreviewDisplaySnapshot(ownerId, memoryItemId)
      if (gen !== generation) {
        snap.revokeAll()
        return
      }
      if (snap.objectUrl) {
        clearPoll()
        absentAttempts = 0
        const previousRevoke = revokeCurrent
        revokeCurrent = snap.revokeAll
        previewObjectUrl.value = snap.objectUrl
        previousRevoke?.()
        return
      }
      snap.revokeAll()
      previewObjectUrl.value = null
      revokeCurrent = null

      if (snap.status === 'absent') {
        absentAttempts += 1
        if (absentAttempts === 1) {
          ensureBookmarkOgPreviewEnqueue(ownerId, memoryItemId)
        }
      } else {
        absentAttempts = 0
      }

      if (
        bookmarkOgPreviewStatusNeedsPoll(snap.status, {
          absentAttempts,
          maxAbsentAttempts: BOOKMARK_OG_PREVIEW_MAX_ABSENT_POLLS
        })
      ) {
        schedulePoll(gen)
      } else {
        clearPoll()
      }
    } catch {
      absentAttempts += 1
      if (
        bookmarkOgPreviewStatusNeedsPoll('absent', {
          absentAttempts,
          maxAbsentAttempts: BOOKMARK_OG_PREVIEW_MAX_ABSENT_POLLS
        })
      ) {
        schedulePoll(gen)
      }
    }
  }

  watch(
    [options.enabled, options.ownerId, options.memoryItemId],
    ([enabled, ownerId, memoryItemId]) => {
      revoke()
      absentAttempts = 0
      if (!enabled || !ownerId?.trim() || !memoryItemId?.trim()) {
        return
      }
      const gen = ++generation
      void loadOnce(gen)
    },
    { immediate: true }
  )

  onUnmounted(() => {
    generation += 1
    revoke()
  })

  return previewObjectUrl
}
