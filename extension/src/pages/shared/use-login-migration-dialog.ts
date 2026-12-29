/**
 * 登录残留一次决策 UI（ADR-018）：Import / Export / Delete。
 * Settings 与 Side Panel 共用；无「稍后再说」。
 */

import { ref } from 'vue'
import {
  fetchLoginMigrationStatus,
  resolveLoginMigration
} from '@/infrastructure/messaging/background-client'
import {
  downloadLocalMemoryBackup,
  localMemoryBackupFilename
} from '@/infrastructure/browser/download-local-memory-envelope'
import { tAccountSyncError } from '@/infrastructure/i18n/background-error'
import { t } from '@/infrastructure/i18n/t'
import { useAppToast } from '@/ui/use-app-toast'
import { triggerMicroConfirm } from '@/ui/use-micro-confirm'
import type { LoginMigrationRecommendedAction } from '@/application/identity/login-migration'
import type { LoginMigrationAction } from '@/core/messaging/account-sync-messages'

/** 当前进行中的迁移动作（供分按钮 busy）；类型权威在 account-sync-messages。 */
export type { LoginMigrationAction }

export function useLoginMigrationDialog() {
  const { success: showToastSuccess } = useAppToast()
  const loginMigrationOpen = ref(false)
  const loginMigrationLoading = ref(false)
  /** 与 loading 同步：标明哪颗按钮 busy */
  const loginMigrationAction = ref<LoginMigrationAction | null>(null)
  const loginMigrationError = ref('')
  const loginMigrationExcerptCount = ref(0)
  const loginMigrationBookmarkCount = ref(0)
  const loginMigrationRecommendedAction = ref<LoginMigrationRecommendedAction>('import')
  /** Export 后提示是否删除未导入副本 */
  const loginMigrationDeleteAfterExportOpen = ref(false)

  /** 已登录时盘点；有残留则恒弹窗（不可稍后再说）。 */
  async function refreshLoginMigrationGate(): Promise<void> {
    try {
      const response = await fetchLoginMigrationStatus()
      if (!response.ok) {
        return
      }
      loginMigrationExcerptCount.value = response.excerptCount
      loginMigrationBookmarkCount.value = response.bookmarkCount
      loginMigrationRecommendedAction.value = response.recommendedAction
      if (response.pending) {
        loginMigrationError.value = ''
        loginMigrationOpen.value = true
      } else {
        loginMigrationOpen.value = false
      }
    } catch {
      // 门闸失败不阻断主 UI
    }
  }

  async function runLoginMigrationImport(): Promise<void> {
    if (loginMigrationLoading.value) {
      return
    }
    loginMigrationLoading.value = true
    loginMigrationAction.value = 'import'
    loginMigrationError.value = ''
    try {
      const response = await resolveLoginMigration('import')
      if (!response.ok) {
        loginMigrationError.value = tAccountSyncError(response.errorCode)
        triggerMicroConfirm('login-migration:import', 'error', {
          label: t('micro_confirm_import_failed'),
          labelIcon: 'circle_alert',
          announce: loginMigrationError.value
        })
        return
      }
      if (response.action !== 'import') {
        loginMigrationError.value = t('settings_error_login_migration')
        triggerMicroConfirm('login-migration:import', 'error', {
          label: t('micro_confirm_import_failed'),
          labelIcon: 'circle_alert',
          announce: loginMigrationError.value
        })
        return
      }
      triggerMicroConfirm('login-migration:import', 'success', {
        label: t('micro_confirm_imported'),
        labelIcon: 'check',
        confetti: true,
        announce: t('settings_login_migration_import_done')
      })
      loginMigrationOpen.value = false
    } catch {
      loginMigrationError.value = t('settings_error_login_migration')
      triggerMicroConfirm('login-migration:import', 'error', {
        label: t('micro_confirm_import_failed'),
        labelIcon: 'circle_alert',
        announce: loginMigrationError.value
      })
    } finally {
      loginMigrationLoading.value = false
      loginMigrationAction.value = null
    }
  }

  async function runLoginMigrationExport(): Promise<void> {
    if (loginMigrationLoading.value) {
      return
    }
    loginMigrationLoading.value = true
    loginMigrationAction.value = 'export'
    loginMigrationError.value = ''
    try {
      // 页面侧直读 IDB；不经 RESOLVE_LOGIN_MIGRATION 回传全库
      // 动态 import：Side Panel 首帧不得拉 application 闭包
      const { assembleLoginMigrationLocalMemoryBackup } =
        await import('@/application/capture/assemble-local-memory-export')
      const payload = await assembleLoginMigrationLocalMemoryBackup()
      downloadLocalMemoryBackup({
        filename: localMemoryBackupFilename('yiveno-residual-backup'),
        ownerId: payload.ownerId,
        items: payload.items,
        memoryNotes: payload.memoryNotes,
        memoryNotesMeta: payload.memoryNotesMeta,
        sourceOwnerIds: payload.sourceOwnerIds,
        preferences: payload.preferences,
        bookmarkNoteAnnotations: payload.bookmarkNoteAnnotations,
        noteEntries: payload.noteEntries,
        portraitFacts: payload.portraitFacts,
        portraitTombstones: payload.portraitTombstones
      })
      triggerMicroConfirm('login-migration:export', 'success', {
        label: t('micro_confirm_exported'),
        labelIcon: 'check',
        confetti: true,
        announce: t('settings_login_migration_export_done', [String(payload.items.length)])
      })
      loginMigrationDeleteAfterExportOpen.value = true
    } catch (error) {
      if (error instanceof Error && error.message === 'SYNC_NOT_AUTHENTICATED') {
        loginMigrationError.value = tAccountSyncError('SYNC_NOT_AUTHENTICATED')
      } else {
        loginMigrationError.value = t('settings_error_login_migration')
      }
      triggerMicroConfirm('login-migration:export', 'error', {
        label: t('micro_confirm_export_failed'),
        labelIcon: 'circle_alert',
        announce: loginMigrationError.value
      })
    } finally {
      loginMigrationLoading.value = false
      loginMigrationAction.value = null
    }
  }

  async function runLoginMigrationDelete(): Promise<void> {
    if (loginMigrationLoading.value) {
      return
    }
    loginMigrationLoading.value = true
    loginMigrationAction.value = 'delete'
    loginMigrationError.value = ''
    try {
      const response = await resolveLoginMigration('delete')
      if (!response.ok) {
        loginMigrationError.value = tAccountSyncError(response.errorCode)
        return
      }
      if (response.action !== 'delete') {
        loginMigrationError.value = t('settings_error_login_migration')
        return
      }
      showToastSuccess(t('settings_login_migration_delete_done', [String(response.deletedCount)]))
      loginMigrationOpen.value = false
      loginMigrationDeleteAfterExportOpen.value = false
    } catch {
      loginMigrationError.value = t('settings_error_login_migration')
    } finally {
      loginMigrationLoading.value = false
      loginMigrationAction.value = null
    }
  }

  function dismissDeleteAfterExport(): void {
    loginMigrationDeleteAfterExportOpen.value = false
    // 仍 pending：主门闸保持打开
  }

  return {
    dismissDeleteAfterExport,
    loginMigrationAction,
    loginMigrationBookmarkCount,
    loginMigrationDeleteAfterExportOpen,
    loginMigrationError,
    loginMigrationExcerptCount,
    loginMigrationLoading,
    loginMigrationOpen,
    loginMigrationRecommendedAction,
    refreshLoginMigrationGate,
    runLoginMigrationDelete,
    runLoginMigrationExport,
    runLoginMigrationImport
  }
}
