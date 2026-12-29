/** 设置页域：AI / MCP / 双线程学习（纯重构，零行为变化）。 */
import { computed, type ComputedRef, type Ref } from 'vue'
import type { DualThreadAggregateSketch } from '@/core/recall/dual-thread/dual-thread-aggregate'
import {
  hasAnyFailureStageCounts,
  resolveDualThreadContributeBlockReason,
  resolveDualThreadContributionDisplay,
  type DualThreadContributeBlockReason,
  type DualThreadSketchUploadState
} from '@/core/recall/dual-thread/dual-thread-consent'
import {
  deleteDualThreadContributedSketches,
  fetchDualThreadLearningStatus,
  setMcpReadOnly,
  updateUserSettings
} from '@/infrastructure/messaging/background-client'
import { tAccountSyncError, tSettingsError } from '@/infrastructure/i18n/background-error'
import { t } from '@/infrastructure/i18n/t'
import { triggerMicroConfirm } from '@/ui/use-micro-confirm'

type SettingsLoadState = 'loading' | 'ready' | 'error'
type SettingsConfirmAction =
  | 'clear_local'
  | 'clear_recall_adaptation'
  | 'delete_cloud'
  | 'privacy_sync'
  | 'delete_dual_thread_contributed'
  | 'clear_behavior'

export type UseSettingsPageAiDeps = {
  aiFeaturesEnabled: Ref<boolean>
  savingAiFeatures: Ref<boolean>
  contentExtractEnabled: Ref<boolean>
  savingContentExtract: Ref<boolean>
  linkStatusSweepEnabled: Ref<boolean>
  savingLinkStatusSweep: Ref<boolean>
  recallOutcomePairSoftAdjustEnabled: Ref<boolean>
  savingRecallOutcomeSoftAdjust: Ref<boolean>
  mcpReadOnlyEnabled: Ref<boolean>
  savingMcpReadOnly: Ref<boolean>
  dualThreadLocalLearningEnabled: Ref<boolean>
  savingDualThreadLocalLearning: Ref<boolean>
  dualThreadContributeAggregatesEnabled: Ref<boolean>
  savingDualThreadContribute: Ref<boolean>
  dualThreadLearningLoading: Ref<boolean>
  dualThreadLearningError: Ref<string>
  dualThreadLearningSketch: Ref<DualThreadAggregateSketch | null>
  dualThreadUploadState: Ref<DualThreadSketchUploadState>
  dualThreadDeleteError: Ref<string>
  dualThreadDeleteWorking: Ref<boolean>
  signedIn: Ref<boolean>
  settingsState: Ref<SettingsLoadState>
  settingsError: Ref<string>
  dataError: Ref<string>
  confirmDialogError: Ref<string>
  confirmDialogAction: Ref<SettingsConfirmAction | null>
  showToastSuccess: (message: string) => void
}

export type UseSettingsPageAiApi = {
  handleAiFeaturesToggle: (nextValue: boolean) => Promise<void>
  handleContentExtractToggle: (nextValue: boolean) => Promise<void>
  handleLinkStatusSweepToggle: (nextValue: boolean) => Promise<void>
  handleRecallOutcomePairSoftAdjustToggle: (nextValue: boolean) => Promise<void>
  handleMcpReadOnlyToggle: (nextValue: boolean) => Promise<void>
  loadDualThreadLearningStatus: () => Promise<void>
  handleDualThreadLocalLearningToggle: (nextValue: boolean) => Promise<void>
  handleDualThreadContributeToggle: (nextValue: boolean) => Promise<void>
  handleDeleteDualThreadContributedSketches: () => void
  executeDeleteDualThreadContributedSketches: () => Promise<boolean>
  dualThreadContributeBlockReason: ComputedRef<DualThreadContributeBlockReason>
  dualThreadContributeDisabled: ComputedRef<boolean>
  dualThreadContributeGateText: ComputedRef<string>
  dualThreadLastContributionText: ComputedRef<string>
  dualThreadLearningHasAttributions: ComputedRef<boolean>
}

export function useSettingsPageAi(deps: UseSettingsPageAiDeps): UseSettingsPageAiApi {
  const {
    aiFeaturesEnabled,
    savingAiFeatures,
    contentExtractEnabled,
    savingContentExtract,
    linkStatusSweepEnabled,
    savingLinkStatusSweep,
    recallOutcomePairSoftAdjustEnabled,
    savingRecallOutcomeSoftAdjust,
    mcpReadOnlyEnabled,
    savingMcpReadOnly,
    dualThreadLocalLearningEnabled,
    savingDualThreadLocalLearning,
    dualThreadContributeAggregatesEnabled,
    savingDualThreadContribute,
    dualThreadLearningLoading,
    dualThreadLearningError,
    dualThreadLearningSketch,
    dualThreadUploadState,
    dualThreadDeleteError,
    dualThreadDeleteWorking,
    signedIn,
    settingsState,
    settingsError,
    dataError,
    confirmDialogError,
    confirmDialogAction,
    showToastSuccess
  } = deps

  /** AI 功能开关（线索理解 + Capture enrichment）。 */
  async function handleAiFeaturesToggle(nextValue: boolean) {
    savingAiFeatures.value = true
    settingsError.value = ''

    try {
      const response = await updateUserSettings({ aiFeaturesEnabled: nextValue })
      if (!response.ok) {
        settingsError.value = tSettingsError(response.errorCode)
        triggerMicroConfirm('settings:switch:ai-features', 'error', {
          label: t('micro_confirm_update_failed'),
          labelIcon: 'circle_alert',
          announce: settingsError.value
        })
        return
      }

      aiFeaturesEnabled.value = response.settings.aiFeaturesEnabled
      triggerMicroConfirm('settings:switch:ai-features', 'success', {
        label: t('micro_confirm_updated'),
        labelIcon: 'check',
        announce: t('settings_ai_toggle')
      })
    } catch {
      settingsError.value = t('settings_error_update')
      triggerMicroConfirm('settings:switch:ai-features', 'error', {
        label: t('micro_confirm_update_failed'),
        labelIcon: 'circle_alert',
        announce: settingsError.value
      })
    } finally {
      savingAiFeatures.value = false
    }
  }

  /** 内容提炼开关（打开库内页 → 云端摘要存摘录；须 AI 总开关开）。 */
  async function handleContentExtractToggle(nextValue: boolean) {
    savingContentExtract.value = true
    settingsError.value = ''

    try {
      const response = await updateUserSettings({ contentExtractEnabled: nextValue })
      if (!response.ok) {
        settingsError.value = tSettingsError(response.errorCode)
        triggerMicroConfirm('settings:switch:content-extract', 'error', {
          label: t('micro_confirm_update_failed'),
          labelIcon: 'circle_alert',
          announce: settingsError.value
        })
        return
      }

      contentExtractEnabled.value = response.settings.contentExtractEnabled
      triggerMicroConfirm('settings:switch:content-extract', 'success', {
        label: t('micro_confirm_updated'),
        labelIcon: 'check',
        announce: t('settings_content_extract_toggle')
      })
    } catch {
      settingsError.value = t('settings_error_update')
      triggerMicroConfirm('settings:switch:content-extract', 'error', {
        label: t('micro_confirm_update_failed'),
        labelIcon: 'circle_alert',
        announce: settingsError.value
      })
    } finally {
      savingContentExtract.value = false
    }
  }

  /** 死链巡检开关（不联动 AI；关则卸闹钟）。 */
  async function handleLinkStatusSweepToggle(nextValue: boolean) {
    savingLinkStatusSweep.value = true
    settingsError.value = ''

    try {
      const response = await updateUserSettings({ linkStatusSweepEnabled: nextValue })
      if (!response.ok) {
        settingsError.value = tSettingsError(response.errorCode)
        triggerMicroConfirm('settings:switch:link-sweep', 'error', {
          label: t('micro_confirm_update_failed'),
          labelIcon: 'circle_alert',
          announce: settingsError.value
        })
        return
      }

      linkStatusSweepEnabled.value = response.settings.linkStatusSweepEnabled
      triggerMicroConfirm('settings:switch:link-sweep', 'success', {
        label: t('micro_confirm_updated'),
        labelIcon: 'check',
        announce: t('settings_link_sweep_toggle')
      })
    } catch {
      settingsError.value = t('settings_error_update')
      triggerMicroConfirm('settings:switch:link-sweep', 'error', {
        label: t('micro_confirm_update_failed'),
        labelIcon: 'circle_alert',
        announce: settingsError.value
      })
    } finally {
      savingLinkStatusSweep.value = false
    }
  }

  /** A 层：暂停 / 恢复本机 Outcome 对软调（不删缓冲）。 */
  async function handleRecallOutcomePairSoftAdjustToggle(nextValue: boolean) {
    savingRecallOutcomeSoftAdjust.value = true
    settingsError.value = ''
    try {
      const response = await updateUserSettings({
        recallOutcomePairSoftAdjustEnabled: nextValue
      })
      if (!response.ok) {
        settingsError.value = tSettingsError(response.errorCode)
        triggerMicroConfirm('settings:switch:outcome-soft-adjust', 'error', {
          label: t('micro_confirm_update_failed'),
          labelIcon: 'circle_alert',
          announce: settingsError.value
        })
        return
      }
      recallOutcomePairSoftAdjustEnabled.value =
        response.settings.recallOutcomePairSoftAdjustEnabled
      triggerMicroConfirm('settings:switch:outcome-soft-adjust', 'success', {
        label: t('micro_confirm_updated'),
        labelIcon: 'check',
        announce: t('settings_data_outcome_soft_adjust_toggle')
      })
    } catch {
      settingsError.value = t('settings_error_update')
      triggerMicroConfirm('settings:switch:outcome-soft-adjust', 'error', {
        label: t('micro_confirm_update_failed'),
        labelIcon: 'circle_alert',
        announce: settingsError.value
      })
    } finally {
      savingRecallOutcomeSoftAdjust.value = false
    }
  }

  /** 只读 MCP beta 开关（§5.10.5）；关闭后本机与云端 MCP 均拒绝。 */
  async function handleMcpReadOnlyToggle(nextValue: boolean) {
    savingMcpReadOnly.value = true
    settingsError.value = ''
    dataError.value = ''
    try {
      const response = await updateUserSettings({ mcpReadOnlyEnabled: nextValue })
      if (!response.ok) {
        settingsError.value = tSettingsError(response.errorCode)
        triggerMicroConfirm('settings:switch:mcp-read-only', 'error', {
          label: t('micro_confirm_update_failed'),
          labelIcon: 'circle_alert',
          announce: settingsError.value
        })
        return
      }
      mcpReadOnlyEnabled.value = response.settings.mcpReadOnlyEnabled
      if (signedIn.value) {
        const sync = await setMcpReadOnly(nextValue)
        if (!sync.ok) {
          settingsError.value = tAccountSyncError(sync.errorCode)
          triggerMicroConfirm('settings:switch:mcp-read-only', 'error', {
            label: t('micro_confirm_update_failed'),
            labelIcon: 'circle_alert',
            announce: settingsError.value
          })
          return
        }
      }
      triggerMicroConfirm('settings:switch:mcp-read-only', 'success', {
        label: t('micro_confirm_updated'),
        labelIcon: 'check',
        announce: t('settings_mcp_toggle')
      })
    } catch {
      settingsError.value = t('settings_error_update')
      triggerMicroConfirm('settings:switch:mcp-read-only', 'error', {
        label: t('micro_confirm_update_failed'),
        labelIcon: 'circle_alert',
        announce: settingsError.value
      })
    } finally {
      savingMcpReadOnly.value = false
    }
  }

  /** privacy 分区：现场计算学习记录草图 + 贡献状态。 */
  async function loadDualThreadLearningStatus() {
    dualThreadLearningLoading.value = true
    dualThreadLearningError.value = ''
    try {
      const response = await fetchDualThreadLearningStatus()
      if (!response.ok) {
        dualThreadLearningError.value = t('settings_dual_thread_status_failed')
        dualThreadLearningSketch.value = null
        return
      }
      dualThreadLocalLearningEnabled.value = response.localLearningEnabled
      dualThreadContributeAggregatesEnabled.value = response.contributeEnabled
      dualThreadLearningSketch.value = response.sketch
      dualThreadUploadState.value = response.uploadState
      if (response.signedIn !== signedIn.value) {
        signedIn.value = response.signedIn
      }
    } catch {
      dualThreadLearningError.value = t('settings_dual_thread_status_failed')
      dualThreadLearningSketch.value = null
    } finally {
      dualThreadLearningLoading.value = false
    }
  }

  /** 暗线·本地学习开关。 */
  async function handleDualThreadLocalLearningToggle(nextValue: boolean) {
    savingDualThreadLocalLearning.value = true
    settingsError.value = ''
    try {
      const response = await updateUserSettings({ dualThreadLocalLearningEnabled: nextValue })
      if (!response.ok) {
        settingsError.value = tSettingsError(response.errorCode)
        triggerMicroConfirm('settings:switch:dual-thread-local', 'error', {
          label: t('micro_confirm_update_failed'),
          labelIcon: 'circle_alert',
          announce: settingsError.value
        })
        return
      }
      dualThreadLocalLearningEnabled.value = response.settings.dualThreadLocalLearningEnabled
      triggerMicroConfirm('settings:switch:dual-thread-local', 'success', {
        label: t('micro_confirm_updated'),
        labelIcon: 'check',
        announce: t('settings_dual_thread_local_learning_toggle')
      })
      if (!nextValue) {
        dualThreadLearningSketch.value = null
      } else {
        await loadDualThreadLearningStatus()
      }
    } catch {
      settingsError.value = t('settings_error_update')
      triggerMicroConfirm('settings:switch:dual-thread-local', 'error', {
        label: t('micro_confirm_update_failed'),
        labelIcon: 'circle_alert',
        announce: settingsError.value
      })
    } finally {
      savingDualThreadLocalLearning.value = false
    }
  }

  /** 暗线·贡献匿名汇总开关。 */
  async function handleDualThreadContributeToggle(nextValue: boolean) {
    savingDualThreadContribute.value = true
    settingsError.value = ''
    try {
      const response = await updateUserSettings({
        dualThreadContributeAggregatesEnabled: nextValue
      })
      if (!response.ok) {
        settingsError.value = tSettingsError(response.errorCode)
        triggerMicroConfirm('settings:switch:dual-thread-contribute', 'error', {
          label: t('micro_confirm_update_failed'),
          labelIcon: 'circle_alert',
          announce: settingsError.value
        })
        return
      }
      dualThreadContributeAggregatesEnabled.value =
        response.settings.dualThreadContributeAggregatesEnabled
      triggerMicroConfirm('settings:switch:dual-thread-contribute', 'success', {
        label: t('micro_confirm_updated'),
        labelIcon: 'check',
        announce: t('settings_dual_thread_contribute_toggle')
      })
      if (nextValue) {
        await loadDualThreadLearningStatus()
      }
    } catch {
      settingsError.value = t('settings_error_update')
      triggerMicroConfirm('settings:switch:dual-thread-contribute', 'error', {
        label: t('micro_confirm_update_failed'),
        labelIcon: 'circle_alert',
        announce: settingsError.value
      })
    } finally {
      savingDualThreadContribute.value = false
    }
  }

  /** 打开删除已贡献匿名汇总确认。 */
  function handleDeleteDualThreadContributedSketches() {
    dualThreadDeleteError.value = ''
    confirmDialogError.value = ''
    confirmDialogAction.value = 'delete_dual_thread_contributed'
  }

  /** 删除已贡献的匿名汇总（确认后执行）。 */
  async function executeDeleteDualThreadContributedSketches(): Promise<boolean> {
    dualThreadDeleteWorking.value = true
    dualThreadDeleteError.value = ''
    try {
      const response = await deleteDualThreadContributedSketches()
      if (!response.ok) {
        const message =
          response.errorCode === 'DUAL_THREAD_DELETE_AUTH_REQUIRED'
            ? t('settings_dual_thread_delete_auth_required')
            : t('settings_dual_thread_delete_failed')
        dualThreadDeleteError.value = message
        confirmDialogError.value = message
        return false
      }
      dualThreadUploadState.value = {
        lastSuccessAtIso: null,
        lastAttemptFailed: false
      }
      showToastSuccess(t('settings_dual_thread_delete_contributed_done'))
      return true
    } catch {
      const message = t('settings_dual_thread_delete_failed')
      dualThreadDeleteError.value = message
      confirmDialogError.value = message
      return false
    } finally {
      dualThreadDeleteWorking.value = false
    }
  }

  const dualThreadContributeBlockReason = computed<DualThreadContributeBlockReason>(() =>
    resolveDualThreadContributeBlockReason({
      localLearningEnabled: dualThreadLocalLearningEnabled.value,
      signedIn: signedIn.value
    })
  )

  /** 门禁阻断（不含 saving：saving 走 AppSwitch busy） */
  const dualThreadContributeDisabled = computed(
    () => dualThreadContributeBlockReason.value != null || settingsState.value !== 'ready'
  )

  const dualThreadContributeGateText = computed(() => {
    const reason = dualThreadContributeBlockReason.value
    if (reason === 'need_local_learning') return t('settings_dual_thread_need_local_learning')
    if (reason === 'need_sign_in') return t('settings_dual_thread_need_sign_in')
    return ''
  })

  const dualThreadLastContributionText = computed(() => {
    const display = resolveDualThreadContributionDisplay({
      state: dualThreadUploadState.value,
      now: new Date()
    })
    switch (display.kind) {
      case 'failed':
        return t('settings_dual_thread_last_contrib_failed')
      case 'never':
        return t('settings_dual_thread_last_contrib_never')
      case 'today':
        return t('settings_dual_thread_last_contrib_today')
      case 'yesterday':
        return t('settings_dual_thread_last_contrib_yesterday')
      case 'date':
        return t('settings_dual_thread_last_contrib_date', [display.isoDate])
    }
  })

  const dualThreadLearningHasAttributions = computed(() => {
    const sketch = dualThreadLearningSketch.value
    if (!sketch) return false
    return hasAnyFailureStageCounts(sketch.failureStageCounts)
  })

  return {
    handleAiFeaturesToggle,
    handleContentExtractToggle,
    handleLinkStatusSweepToggle,
    handleRecallOutcomePairSoftAdjustToggle,
    handleMcpReadOnlyToggle,
    loadDualThreadLearningStatus,
    handleDualThreadLocalLearningToggle,
    handleDualThreadContributeToggle,
    handleDeleteDualThreadContributedSketches,
    executeDeleteDualThreadContributedSketches,
    dualThreadContributeBlockReason,
    dualThreadContributeDisabled,
    dualThreadContributeGateText,
    dualThreadLastContributionText,
    dualThreadLearningHasAttributions
  }
}
