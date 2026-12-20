/**
 * Detail / Vault：条目云同步视觉上下文（GET_SYNC_STATUS + SyncRuntime）。
 * 不新造状态机；水位与 running 均来自既有源。
 */
import { onMounted, onUnmounted, ref, type Ref } from 'vue'

import type { SyncRuntime } from '@/core/identity/sync-runtime'
import {
  getSyncRuntime,
  watchSyncRuntimeStorage
} from '@/infrastructure/identity/sync-runtime-service'
import { fetchSyncStatus } from '@/infrastructure/messaging/background-client'

export type MemoryCloudSyncContext = {
  signedIn: boolean
  syncEnabled: boolean
  lastPushedAt: string | undefined
  syncRuntime: SyncRuntime | null
}

export function useMemoryCloudSyncContext(): {
  cloudSyncContext: Ref<MemoryCloudSyncContext | null>
  refreshCloudSyncContext: () => Promise<void>
} {
  const cloudSyncContext = ref<MemoryCloudSyncContext | null>(null)
  let stopWatchRuntime: (() => void) | null = null

  async function refreshCloudSyncContext(): Promise<void> {
    try {
      const [status, runtime] = await Promise.all([
        fetchSyncStatus({ includeRemote: false }),
        getSyncRuntime()
      ])
      if (!status.ok) {
        cloudSyncContext.value = null
        return
      }
      cloudSyncContext.value = {
        signedIn: status.signedIn,
        syncEnabled: status.syncEnabled,
        lastPushedAt: status.lastPushedAt,
        syncRuntime: runtime
      }
    } catch {
      cloudSyncContext.value = null
    }
  }

  onMounted(() => {
    void refreshCloudSyncContext()
    stopWatchRuntime = watchSyncRuntimeStorage(() => {
      void refreshCloudSyncContext()
    })
  })

  onUnmounted(() => {
    stopWatchRuntime?.()
    stopWatchRuntime = null
  })

  return { cloudSyncContext, refreshCloudSyncContext }
}
