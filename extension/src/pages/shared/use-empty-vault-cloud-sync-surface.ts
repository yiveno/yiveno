/**
 * 空库云同步分流：watch SyncRuntime + GET_SYNC_STATUS 本机态。
 * Side Panel / Vault 复用 resolveEmptyVaultSyncSurface。
 */

import { computed, onMounted, onUnmounted, ref, type ComputedRef, type Ref } from 'vue'

import {
  resolveEmptyVaultSyncSurface,
  type EmptyVaultSyncSurface
} from '@/core/identity/empty-vault-sync-surface'
import type { SyncRuntime } from '@/core/identity/sync-runtime'
import {
  getSyncRuntime,
  watchSyncRuntimeStorage
} from '@/infrastructure/identity/sync-runtime-service'
import { fetchSyncStatus, setSyncEnabled } from '@/infrastructure/messaging/background-client'

export function useEmptyVaultCloudSyncSurface(input: {
  vaultEmpty: Ref<boolean> | ComputedRef<boolean>
  /**
   * syncRuntime 从 running 离开且当时 vaultEmpty 时回调（调用方重探本机库）。
   * 云端真 0 条亦收起「同步中」空态；有条目则配合 vault revision bump 刷新。
   */
  onSyncSettledWhileVaultEmpty?: () => void
}): {
  emptyVaultSyncSurface: ComputedRef<EmptyVaultSyncSurface>
  refreshEmptyVaultCloudSync: () => Promise<void>
  retryCloudPull: () => Promise<void>
  cloudPullRetryBusy: Ref<boolean>
} {
  const syncRuntime = ref<SyncRuntime | null>(null)
  const syncRuntimeKnown = ref(false)
  const signedIn = ref(false)
  const syncEnabled = ref(false)
  const syncRuntimeStaleTick = ref(0)
  const cloudPullRetryBusy = ref(false)
  let stopWatchRuntime: (() => void) | null = null
  let staleTickTimer: ReturnType<typeof setInterval> | null = null
  /** 上一拍是否 running；用于检测「离开 running」。 */
  let wasSyncRunning = false

  function noteSyncRuntimeTransition(runtime: SyncRuntime | null): void {
    const nowRunning = runtime?.state === 'running'
    if (wasSyncRunning && !nowRunning && input.vaultEmpty.value) {
      input.onSyncSettledWhileVaultEmpty?.()
    }
    wasSyncRunning = nowRunning
  }

  async function refreshEmptyVaultCloudSync(): Promise<void> {
    try {
      const [status, runtime] = await Promise.all([
        fetchSyncStatus({ includeRemote: false }),
        getSyncRuntime()
      ])
      syncRuntime.value = runtime
      syncRuntimeKnown.value = true
      noteSyncRuntimeTransition(runtime)
      if (status.ok) {
        signedIn.value = status.signedIn
        syncEnabled.value = status.syncEnabled
      }
    } catch {
      // 读失败保留上次；不猜
    }
  }

  async function retryCloudPull(): Promise<void> {
    if (cloudPullRetryBusy.value) {
      return
    }
    cloudPullRetryBusy.value = true
    try {
      await setSyncEnabled(true)
      await refreshEmptyVaultCloudSync()
    } finally {
      cloudPullRetryBusy.value = false
    }
  }

  const emptyVaultSyncSurface = computed((): EmptyVaultSyncSurface => {
    // 依赖 staleTick：running 超时自愈重算
    void syncRuntimeStaleTick.value
    return resolveEmptyVaultSyncSurface({
      vaultEmpty: input.vaultEmpty.value,
      signedIn: signedIn.value,
      syncEnabled: syncEnabled.value,
      runtimeKnown: syncRuntimeKnown.value,
      runtime: syncRuntime.value,
      nowMs: Date.now()
    })
  })

  onMounted(() => {
    void refreshEmptyVaultCloudSync()
    stopWatchRuntime = watchSyncRuntimeStorage(() => {
      void refreshEmptyVaultCloudSync()
    })
    staleTickTimer = setInterval(() => {
      syncRuntimeStaleTick.value += 1
    }, 30_000)
  })

  onUnmounted(() => {
    stopWatchRuntime?.()
    stopWatchRuntime = null
    if (staleTickTimer !== null) {
      clearInterval(staleTickTimer)
      staleTickTimer = null
    }
  })

  return {
    emptyVaultSyncSurface,
    refreshEmptyVaultCloudSync,
    retryCloudPull,
    cloudPullRetryBusy
  }
}
