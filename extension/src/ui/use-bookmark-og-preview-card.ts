/**
 * 单卡书签 bkog：挂载读图，卸载 revoke（Recall / 无虚拟列表托管时）。
 */
import { onUnmounted, ref, watch, type Ref } from 'vue'

import { loadBookmarkOgPreviewDisplaySnapshot } from '@/application/memory/load-bookmark-og-preview-display'

export function useBookmarkOgPreviewCard(options: {
  enabled: Ref<boolean>
  ownerId: Ref<string | null | undefined>
  memoryItemId: Ref<string | null | undefined>
}): Ref<string | null> {
  const previewObjectUrl = ref<string | null>(null)
  let revokeCurrent: (() => void) | null = null
  let generation = 0

  function revoke(): void {
    revokeCurrent?.()
    revokeCurrent = null
    previewObjectUrl.value = null
  }

  watch(
    [options.enabled, options.ownerId, options.memoryItemId],
    ([enabled, ownerId, memoryItemId]) => {
      revoke()
      if (!enabled || !ownerId?.trim() || !memoryItemId?.trim()) {
        return
      }
      const gen = ++generation
      void loadBookmarkOgPreviewDisplaySnapshot(ownerId.trim(), memoryItemId.trim()).then(snap => {
        if (gen !== generation) {
          snap.revokeAll()
          return
        }
        if (!snap.objectUrl) {
          snap.revokeAll()
          return
        }
        revokeCurrent = snap.revokeAll
        previewObjectUrl.value = snap.objectUrl
      })
    },
    { immediate: true }
  )

  onUnmounted(() => {
    generation += 1
    revoke()
  })

  return previewObjectUrl
}
