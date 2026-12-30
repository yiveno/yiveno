/** 设置页域：导出 / 恢复 / 清本地库 / 媒体用量（纯重构，零行为变化）。 */
import { ref, type Ref } from 'vue'
import {
  authSignOut,
  clearLocalMemory,
  clearLocalRecallAdaptation,
  clearPagePreviewCache,
  getMemoryMediaUsage,
  importLocalMemory
} from '@/infrastructure/messaging/background-client'
import { assembleCurrentOwnerLocalMemoryBackup } from '@/application/capture/assemble-local-memory-export'
import { LocalMemoryImportError } from '@/application/capture/import-local-memory-service'
import { importSignOutPreservationZip } from '@/application/capture/import-sign-out-preservation-zip'
import {
  localMemoryBackupFilename,
  prepareLocalMemoryBackup
} from '@/infrastructure/browser/download-local-memory-envelope'
import { tAccountSyncError, tLocalMemoryImportError } from '@/infrastructure/i18n/background-error'
import { t } from '@/infrastructure/i18n/t'
import { logger } from '@/infrastructure/logging/logger'
import {
  buildExportParcelRitualLabel,
  resolveExportParcelRecipientName
} from '@/ui/export-parcel-ritual-meta'
import { prepareExportParcelRitual } from '@/ui/use-export-parcel-ritual'
import { prepareImportUnboxRitual } from '@/ui/use-import-unbox-ritual'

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
  restoreWorking: Ref<boolean>
  mediaUsageTotalBytes: Ref<number | null>
  mediaUsageBlobCount: Ref<number | null>
  mediaUsageSoftQuotaBytes: Ref<number | null>
  mediaUsageOverSoftQuota: Ref<boolean>
  mediaUsageState: Ref<SettingsLoadState>
  mediaUsageClearWorking: Ref<boolean>
  restoreFileInputRef: Ref<HTMLInputElement | null>
  accountDisplayName: Ref<string>
  accountEmail: Ref<string>
  showToastSuccess: (message: string) => void
  showToastError: (message: string) => void
  refreshSyncStatus: () => Promise<void>
  applySignedOutUiState: () => void
}

export type UseSettingsPageDataApi = {
  handleExportLocalMemory: () => Promise<void>
  loadMemoryMediaUsage: () => Promise<void>
  handleClearPagePreviewCache: () => Promise<void>
  handlePickRestoreBackupFile: () => void
  handleRestoreBackupFileSelected: (event: Event) => Promise<void>
  /** 失败后保留的文件引用；有值时可一键重试。 */
  pendingRestoreFile: Ref<File | null>
  restoreError: Ref<string>
  retryRestoreBackupFile: () => Promise<void>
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
    restoreWorking,
    mediaUsageTotalBytes,
    mediaUsageBlobCount,
    mediaUsageSoftQuotaBytes,
    mediaUsageOverSoftQuota,
    mediaUsageState,
    mediaUsageClearWorking,
    restoreFileInputRef,
    accountDisplayName,
    accountEmail,
    showToastSuccess,
    showToastError,
    refreshSyncStatus,
    applySignedOutUiState
  } = deps

  /** 恢复失败保留 File，便于直接重试（勿逼重选）。 */
  const pendingRestoreFile = ref<File | null>(null)
  const restoreError = ref('')

  async function handleExportLocalMemory() {
    if (exportWorking.value || dataWorking.value || restoreWorking.value) {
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
      showToastSuccess(t('settings_media_clear_previews_done', [String(response.cleared)]))
      void loadMemoryMediaUsage()
    } catch {
      showToastError(t('settings_media_clear_previews_failed'))
    } finally {
      mediaUsageClearWorking.value = false
    }
  }

  /** 触发本地 Backup 恢复文件选择；若已有失败保留文件则直接重试。 */
  function handlePickRestoreBackupFile(): void {
    if (restoreWorking.value || dataWorking.value || exportWorking.value) {
      return
    }
    if (pendingRestoreFile.value && restoreError.value) {
      void retryRestoreBackupFile()
      return
    }
    restoreFileInputRef.value?.click()
  }

  /** 用保留的 File 直接再跑恢复。 */
  async function retryRestoreBackupFile(): Promise<void> {
    const file = pendingRestoreFile.value
    if (!file || restoreWorking.value) {
      return
    }
    await runRestoreBackupFile(file)
  }

  /** 读取所选 Backup JSON 或退出保全 zip 并恢复（merge/upsert）。 */
  async function handleRestoreBackupFileSelected(event: Event): Promise<void> {
    const input = event.target
    if (!(input instanceof HTMLInputElement)) {
      return
    }
    const file = input.files?.[0]
    // 清空 input 值以便同名文件可再选；File 对象另存 pendingRestoreFile
    input.value = ''
    if (!file || restoreWorking.value) {
      return
    }
    await runRestoreBackupFile(file)
  }

  async function runRestoreBackupFile(file: File): Promise<void> {
    pendingRestoreFile.value = file
    restoreError.value = ''
    restoreWorking.value = true
    try {
      const isZip =
        file.name.toLowerCase().endsWith('.zip') ||
        file.type === 'application/zip' ||
        file.type === 'application/x-zip-compressed'

      if (isZip) {
        const bytes = new Uint8Array(await file.arrayBuffer())
        const result = await importSignOutPreservationZip(bytes)
        const skipped = result.skippedItems + result.skippedNotes + result.skippedAssets
        prepareImportUnboxRitual({
          importedCount: result.restoredItems,
          failedCount: skipped,
          failures: skipped > 0 ? [{ path: file.name, reason: `skipped:${skipped}` }] : [],
          notesCount: result.restoredNotes,
          showUndo: false
        })
        const sidecarCorrupt = result.unresolvedImageRefs.some(
          imageRef =>
            imageRef.reason.startsWith('manifest_') || imageRef.reason.startsWith('media_index_')
        )
        const imageFailures = result.unresolvedImageRefs.filter(
          imageRef =>
            !imageRef.reason.startsWith('manifest_') && !imageRef.reason.startsWith('media_index_')
        )
        if (sidecarCorrupt) {
          // 侧车损坏：单独提示文件损坏，不报「1 张图片」
          showToastError(t('settings_privacy_restore_sidecar_corrupt'))
        } else if (imageFailures.length > 0) {
          showToastError(
            t('settings_privacy_restore_images_partial', [String(imageFailures.length)])
          )
        }
        pendingRestoreFile.value = null
        await Promise.all([refreshSyncStatus(), loadMemoryMediaUsage()])
        return
      }

      const content = await file.text()
      const response = await importLocalMemory({ content })
      if (!response.ok) {
        restoreError.value = tLocalMemoryImportError(response.errorCode)
        return
      }
      const skipped = response.skippedItems + response.skippedNotes
      prepareImportUnboxRitual({
        importedCount: response.restoredItems,
        failedCount: skipped,
        failures: skipped > 0 ? [{ path: file.name, reason: `skipped:${skipped}` }] : [],
        notesCount: response.restoredNotes,
        showUndo: false
      })
      pendingRestoreFile.value = null
      await Promise.all([refreshSyncStatus(), loadMemoryMediaUsage()])
    } catch (error) {
      if (error instanceof LocalMemoryImportError) {
        restoreError.value = tLocalMemoryImportError(error.errorCode)
      } else {
        restoreError.value = t('error_local_import_failed')
      }
    } finally {
      restoreWorking.value = false
    }
  }

  /** 清除本机记忆（不动 Chrome 原生书签）。 */
  function handleClearLocalMemory() {
    if (dataWorking.value || exportWorking.value || restoreWorking.value || signingOut.value) {
      return
    }
    confirmDialogError.value = ''
    confirmDialogAction.value = 'clear_local'
  }

  /** 仅清除本机 Recall 适应信号（Outcome 对 + TTE 环）。 */
  function handleClearLocalRecallAdaptation() {
    if (dataWorking.value || exportWorking.value || restoreWorking.value || signingOut.value) {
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
        showToastSuccess(t('settings_data_clear_local_done', [String(response.clearedCount)]))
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
        showToastSuccess(
          t('settings_data_clear_local_done_sync_off', [String(response.clearedCount)])
        )
      } else {
        showToastSuccess(t('settings_data_clear_local_done', [String(response.clearedCount)]))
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
      showToastSuccess(t('settings_data_clear_recall_adaptation_done'))
      return true
    } catch {
      confirmDialogError.value = t('settings_error_local_recall_adaptation_clear')
      return false
    } finally {
      dataWorking.value = false
    }
  }

  /** 立即跑一轮增量同步（不整侧 replace）。 */

  return {
    handleExportLocalMemory,
    loadMemoryMediaUsage,
    handleClearPagePreviewCache,
    handlePickRestoreBackupFile,
    handleRestoreBackupFileSelected,
    pendingRestoreFile,
    restoreError,
    retryRestoreBackupFile,
    handleClearLocalMemory,
    handleClearLocalRecallAdaptation,
    executeClearLocalMemory,
    executeClearLocalRecallAdaptation
  }
}
