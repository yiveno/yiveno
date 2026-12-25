/**
 * 虚拟列表可见书签行：懒加载 bkog ObjectURL，离屏回收。
 */
import { onUnmounted, shallowRef, watch, type ComputedRef } from 'vue'

import { loadBookmarkOgPreviewDisplaySnapshot } from '@/application/memory/load-bookmark-og-preview-display'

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
  let loadGeneration = 0

  function revokeItem(memoryItemId: string): void {
    revokeByItemId.get(memoryItemId)?.()
    revokeByItemId.delete(memoryItemId)
    if (urlByItemId.value.has(memoryItemId)) {
      const next = new Map(urlByItemId.value)
      next.delete(memoryItemId)
      urlByItemId.value = next
    }
  }

  function revokeAll(): void {
    for (const id of [...revokeByItemId.keys()]) {
      revokeItem(id)
    }
  }

  watch(
    options.loadKeys,
    keys => {
      const visible = new Set(keys.map(k => k.memoryItemId))
      for (const id of revokeByItemId.keys()) {
        if (!visible.has(id)) {
          revokeItem(id)
        }
      }

      const gen = ++loadGeneration
      for (const key of keys) {
        if (revokeByItemId.has(key.memoryItemId)) {
          continue
        }
        void (async () => {
          try {
            const snap = await loadBookmarkOgPreviewDisplaySnapshot(key.ownerId, key.memoryItemId)
            if (
              gen !== loadGeneration ||
              !options.loadKeys.value.some(k => k.memoryItemId === key.memoryItemId)
            ) {
              snap.revokeAll()
              return
            }
            if (!snap.objectUrl) {
              snap.revokeAll()
              return
            }
            revokeByItemId.set(key.memoryItemId, snap.revokeAll)
            const next = new Map(urlByItemId.value)
            next.set(key.memoryItemId, snap.objectUrl)
            urlByItemId.value = next
          } catch {
            // 静默：保持 favicon 托盘
          }
        })()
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
