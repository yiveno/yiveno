/**
 * Side Panel 空库云同步分流 + Idle 空态展示（从 page 抽出；零行为）。
 */
import { computed, type ComputedRef, type Ref } from 'vue'
import { useEmptyVaultCloudSyncSurface } from '@/pages/shared/use-empty-vault-cloud-sync-surface'
import { t } from '@/infrastructure/i18n/t'
import type {
  RecallShellTextSegment,
  RecallShellVaultState
} from '@/core/recall/recall-shell-empty-copy'

export type UseSidepanelIdleEmptyOptions = {
  vaultState: Ref<RecallShellVaultState>
  idleEmptyCopy: ComputedRef<{
    title: string
    body: string
    bodySegments?: RecallShellTextSegment[]
  } | null>
  probeMemoryVault: () => void | Promise<void>
}

/** 空库云同步表面 + Idle 空态文案（拉取中 / 失败优先）。 */
export function useSidepanelIdleEmpty(options: UseSidepanelIdleEmptyOptions) {
  const { vaultState, idleEmptyCopy, probeMemoryVault } = options

  /** 空库时云同步分流优先于书签空库文案 */
  const vaultEmptyForCloudSync = computed(() => vaultState.value === 'empty')
  const { emptyVaultSyncSurface, retryCloudPull, cloudPullRetryBusy, refreshEmptyVaultCloudSync } =
    useEmptyVaultCloudSyncSurface({
      vaultEmpty: vaultEmptyForCloudSync,
      onSyncSettledWhileVaultEmpty: () => {
        void probeMemoryVault()
      }
    })

  /** Idle 空态：仅拉取中 / 失败（runtime 实证）优先；不预设未开云同步 */
  const idleEmptyDisplay = computed(() => {
    const surface = emptyVaultSyncSurface.value
    if (surface.kind === 'pulling') {
      const progress = surface.progress
      const body =
        progress.mode === 'counted'
          ? t('empty_vault_cloud_pulling_counts', [
              String(progress.processed),
              String(progress.total)
            ])
          : t('empty_vault_cloud_pulling_body')
      return {
        title: t('empty_vault_cloud_pulling_title'),
        body,
        showProgressBar: progress.mode === 'counted',
        progressRatio: progress.mode === 'counted' ? progress.ratio : null,
        showSpinner: progress.mode !== 'counted',
        showRetry: false,
        suppressBookmarkCta: true
      }
    }
    if (surface.kind === 'failed') {
      return {
        title: t('empty_vault_cloud_failed_title'),
        body: t('empty_vault_cloud_failed_body'),
        showProgressBar: false,
        progressRatio: null,
        showSpinner: false,
        showRetry: true,
        suppressBookmarkCta: true
      }
    }
    return {
      title: idleEmptyCopy.value?.title ?? t('popup_welcome_title'),
      body: idleEmptyCopy.value?.body ?? t('popup_welcome_body'),
      bodySegments: idleEmptyCopy.value?.bodySegments,
      showProgressBar: false,
      progressRatio: null,
      showSpinner: false,
      showRetry: false,
      suppressBookmarkCta: false
    }
  })

  return {
    vaultEmptyForCloudSync,
    emptyVaultSyncSurface,
    retryCloudPull,
    cloudPullRetryBusy,
    refreshEmptyVaultCloudSync,
    idleEmptyDisplay
  }
}
