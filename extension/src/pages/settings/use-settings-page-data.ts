/** 设置页域：导出 / 清本地库 / 媒体用量（纯重构，零行为变化）。 */
import type { Ref } from 'vue'
import {
  authSignOut,
  clearLocalMemory,
  clearLocalRecallAdaptation,
  clearPagePreviewCache,
  getMemoryMediaUsage
} from '@/infrastructure/messaging/background-client'
import { assembleCurrentOwnerLocalMemoryBackup } from '@/application/capture/assemble-local-memory-export'
import {
  localMemoryBackupFilename,
  prepareLocalMemoryBackup
} from '@/infrastructure/browser/download-local-memory-envelope'
import { tAccountSyncError } from '@/infrastructure/i18n/background-error'
import { t } from '@/infrastructure/i18n/t'
import { logger } from '@/infrastructure/logging/logger'
import {
  buildExportParcelRitualLabel,
  resolveExportParcelRecipientName
} from '@/ui/export-parcel-ritual-meta'
import { prepareExportParcelRitual } from '@/ui/use-export-parcel-ritual'

type SettingsConfirmAction =
  | 'clear_local'
  | 'clear_recall_adaptation'
  | 'delete_cloud'
  | 'privacy_sync'
  | 'delete_dual_thread_contributed'
  | 'clear_behavior'

type SettingsLoadState = 'loading' | 'ready' | 'error'

export type UseSettingsPageDataDeps = {
  signedIn: Ref<boolean>
  signingOut: Ref<boolean>
  dataWorking: Ref<boolean>
  syncEnabled: Ref<boolean>
  chromeBookmarkSyncEnabled: Ref<boolean>
  confirmDialogAction: Ref<SettingsConfirmAction | null>
  confirmDialogError: Ref<string>
  exportWorking: Ref<boolean>
  mediaUsageTotalBytes: Ref<number | null>
  mediaUsageBlobCount: Ref<number | null>
  mediaUsageSoftQuotaBytes: Ref<number | null>
  mediaUsageOverSoftQuota: Ref<boolean>
  mediaUsageState: Ref<SettingsLoadState>
  mediaUsageClearWorking: Ref<boolean>
  accountDisplayName: Ref<string>
  accountEmail: Ref<string>
  showToastError: (message: string) => void
  refreshSyncStatus: () => Promise<void>
  applySignedOutUiState: () => void
}

export type UseSettingsPageDataApi = {
  handleExportLocalMemory: () => Promise<void>
  loadMemoryMediaUsage: () => Promise<void>
  handleClearPagePreviewCache: () => Promise<void>
  handleClearLocalMemory: () => void
  handleClearLocalRecallAdaptation: () => void
  executeClearLocalMemory: () => Promise<boolean>
  executeClearLocalRecallAdaptation: () => Promise<boolean>
}

export function useSettingsPageData(deps: UseSettingsPageDataDeps): UseSettingsPageDataApi {
  const {
    signedIn,
    signingOut,
    dataWorking,
    syncEnabled,
    chromeBookmarkSyncEnabled,
    confirmDialogAction,
    confirmDialogError,
    exportWorking,
    mediaUsageTotalBytes,
    mediaUsageBlobCount,
    mediaUsageSoftQuotaBytes,
    mediaUsageOverSoftQuota,
    mediaUsageState,
    mediaUsageClearWorking,
    accountDisplayName,
    accountEmail,
    showToastError,
    refreshSyncStatus,
    applySignedOutUiState
  } = deps

  async function handleExportLocalMemory() {
    if (exportWorking.value || dataWorking.value) {
      return
    }
    exportWorking.value = true
    try {
      // 页面侧直读 IDB 组装；禁止 sendMessage 回传含向量的全库
      const payload = await assembleCurrentOwnerLocalMemoryBackup()
      const prepared = prepareLocalMemoryBackup({
        filename: localMemoryBackupFilename('yiveno-memory-export'),
        ownerId: payload.ownerId,
        items: payload.items,
        memoryNotes: payload.memoryNotes,
        memoryNotesMeta: payload.memoryNotesMeta,
        preferences: payload.preferences,
        bookmarkNoteAnnotations: payload.bookmarkNoteAnnotations,
        noteEntries: payload.noteEntries,
        portraitFacts: payload.portraitFacts,
        portraitTombstones: payload.portraitTombstones
      })
      // 先组包算摘要开确认中间态；confirm 才真下载（失败不打开）
      prepareExportParcelRitual({
        ...buildExportParcelRitualLabel({
          itemCount: prepared.itemCount,
          byteLength: prepared.byteLength,
          checksumShort: prepared.checksumShort,
          exportedAt: prepared.exportedAt
        }),
        recipientName: resolveExportParcelRecipientName({
          displayName: accountDisplayName.value,
          email: accountEmail.value
        }),
        pending: { filename: prepared.filename, blob: prepared.blob }
      })
    } catch {
      showToastError(t('settings_error_local_export'))
    } finally {
      exportWorking.value = false
    }
  }

  /** 读本机摘录媒体用量（blob meta）。 */
  async function loadMemoryMediaUsage(): Promise<void> {
    mediaUsageState.value = 'loading'
    try {
      const response = await getMemoryMediaUsage()
      if (!response.ok) {
        mediaUsageState.value = 'error'
        return
      }
      mediaUsageTotalBytes.value = response.totalBytes
      mediaUsageBlobCount.value = response.blobCount
      mediaUsageSoftQuotaBytes.value = response.softQuotaBytes
      mediaUsageOverSoftQuota.value = response.overSoftQuota
      mediaUsageState.value = 'ready'
    } catch (error) {
      mediaUsageState.value = 'error'
      logger.warn('Settings', '读媒体用量失败', {
        error: error instanceof Error ? error.message : String(error)
      })
    }
  }

  /** 清理可重建 page preview（不清用户摘录图）。 */
  async function handleClearPagePreviewCache(): Promise<void> {
    if (mediaUsageClearWorking.value || dataWorking.value) {
      return
    }
    mediaUsageClearWorking.value = true
    try {
      const response = await clearPagePreviewCache()
      if (!response.ok) {
        showToastError(t('settings_media_clear_previews_failed'))
        return
      }
      void loadMemoryMediaUsage()
    } catch {
      showToastError(t('settings_media_clear_previews_failed'))
    } finally {
      mediaUsageClearWorking.value = false
    }
  }

  /** 清除本机记忆（不动 Chrome 原生书签）。 */
  function handleClearLocalMemory() {
    if (dataWorking.value || exportWorking.value || signingOut.value) {
      return
    }
    confirmDialogError.value = ''
    confirmDialogAction.value = 'clear_local'
  }

  /** 仅清除本机 Recall 适应信号（Outcome 对 + TTE 环）。 */
  function handleClearLocalRecallAdaptation() {
    if (dataWorking.value || exportWorking.value || signingOut.value) {
      return
    }
    confirmDialogError.value = ''
    confirmDialogAction.value = 'clear_recall_adaptation'
  }

  async function executeClearLocalMemory(): Promise<boolean> {
    dataWorking.value = true
    try {
      // 已登录：清空同时退出，防止同步回灌（与退出 clear_local 同核）
      if (signedIn.value) {
        const response = await authSignOut('clear_local')
        if (!response.ok) {
          confirmDialogError.value = tAccountSyncError(response.errorCode)
          return false
        }
        applySignedOutUiState()
        await refreshSyncStatus()
        return true
      }

      const response = await clearLocalMemory()
      if (!response.ok) {
        confirmDialogError.value = tAccountSyncError(response.errorCode)
        return false
      }
      chromeBookmarkSyncEnabled.value = false
      if (response.syncDisabled) {
        syncEnabled.value = false
      }
      await refreshSyncStatus()
      return true
    } catch {
      confirmDialogError.value = t('settings_error_local_clear')
      return false
    } finally {
      dataWorking.value = false
    }
  }

  async function executeClearLocalRecallAdaptation(): Promise<boolean> {
    dataWorking.value = true
    try {
      const response = await clearLocalRecallAdaptation()
      if (!response.ok) {
        confirmDialogError.value = tAccountSyncError(response.errorCode)
        return false
      }
      return true
    } catch {
      confirmDialogError.value = t('settings_error_local_recall_adaptation_clear')
      return false
    } finally {
      dataWorking.value = false
    }
  }

  return {
    handleExportLocalMemory,
    loadMemoryMediaUsage,
    handleClearPagePreviewCache,
    handleClearLocalMemory,
    handleClearLocalRecallAdaptation,
    executeClearLocalMemory,
    executeClearLocalRecallAdaptation
  }
}
