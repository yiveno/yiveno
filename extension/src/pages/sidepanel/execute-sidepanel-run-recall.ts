/**
 * Side Panel runRecall 执行体（请求 / 失败轮 / 成功委托 apply）。
 * 从 use-sidepanel-recall 机械抽出；经注入 deps，零行为。
 */
import { nextTick, type Ref } from 'vue'
import { toCloneableAccumulated } from '@/pages/sidepanel/cloneable-recall-dialog-accumulated'
import {
  resolveRecallFailedResponseCopy,
  resolveRecallThrownCopy
} from '@/pages/sidepanel/resolve-recall-failed-copy'
import { tRecallError } from '@/infrastructure/i18n/background-error'
import { t } from '@/infrastructure/i18n/t'
import { cancelRecall, recallWithClue } from '@/infrastructure/messaging/background-client'
import { readBrowserOnline } from '@/infrastructure/browser/browser-online'
import { createAssistantTurn } from '@/pages/sidepanel/build-assistant-turn'
import type { ConversationTurn } from '@/pages/sidepanel/recall-conversation-types'
import type { RecallDialogState } from '@/core/recall/merge-recall-dialog-turn'
import type { RecallResult } from '@/core/recall/recall-result'
import type { PageContextMode } from '@/core/recall/page-context-mode'
import type { RecallSourceScope } from '@/core/recall/recall-source-scope'
import type { RecallShellVaultState } from '@/core/recall/recall-shell-empty-copy'
import type { PortraitPanelExposed } from '@/pages/sidepanel/portrait-panel-api'
import type { RecallOutcomeSessionState } from '@/core/recall/recall-outcome-session'
import type { createRecallTelemetryRecorder } from '@/infrastructure/analytics/recall-telemetry-recorder'
import type { RecallWaitProgressSnapshot } from '@/core/recall/recall-telemetry-model'
import { applySidepanelRecallSuccess } from '@/pages/sidepanel/apply-sidepanel-recall-success'
import type RecallComposer from '@/pages/sidepanel/components/RecallComposer.vue'

export type ExecuteSidepanelRunRecallDeps = {
  isRecallRefreshing: Ref<boolean>
  errorMessage: Ref<string>
  dialogState: Ref<RecallDialogState>
  conversationTurns: Ref<ConversationTurn[]>
  consecutiveRecallMissCount: Ref<number>
  outcomeSession: Ref<RecallOutcomeSessionState>
  signedIn: Ref<boolean | null>
  aiFeaturesEnabled: Ref<boolean | null>
  vaultState: Ref<RecallShellVaultState>
  voiceOpenAutoOpenAfterResult: Ref<boolean>
  clearVoiceRecallAutoFlags: () => void
  portraitPanelRef: Ref<PortraitPanelExposed | null>
  pageContextDomain: Ref<string | null>
  pageContextMode: Ref<PageContextMode>
  recallSourceScope: Ref<RecallSourceScope>
  clueInputRef: Ref<InstanceType<typeof RecallComposer> | null>
  recallProgressStartedAt: Ref<number>
  recallTelemetry: ReturnType<typeof createRecallTelemetryRecorder>
  clearRecallVisibleProgressUi: () => void
  startRecallVisibleProgressUi: (progressRequestId: string) => void
  finishRecallVisibleProgressUi: () => void
  snapshotWaitProgress: () => RecallWaitProgressSnapshot
  continuingContextStatus: (
    priorUtterances: string[],
    accumulated: RecallDialogState['accumulated'],
    dismissedIds: string[]
  ) => { contextStatus?: string }
  collectResultIdsFromRecall: (result: {
    topPick: RecallResult['topPick']
    alsoPossible: RecallResult['alsoPossible']
  }) => string[]
  resolveMissAssistantCopy: Parameters<
    typeof applySidepanelRecallSuccess
  >[0]['resolveMissAssistantCopy']
  nextTurnId: () => string
  refreshPageContextDomain: () => Promise<void>
  probeMemoryVault: () => void | Promise<void>
  getRecallRequestId: () => number
  bumpRecallRequestId: () => number
  saneFusionGuardId: Ref<string | null>
  getLastSaneTelemetryKey: () => string | null
  setLastSaneTelemetryKey: (key: string | null) => void
}

/** 构造与原文一致的 runRecall（含 requestId 世代与 finally 清语音标志）。 */
export function createSidepanelRunRecall(deps: ExecuteSidepanelRunRecallDeps) {
  return async function runRecall(
    trimmedClue: string,
    recallOptions?: { seedResult?: RecallResult }
  ): Promise<void> {
    const trimmed = trimmedClue.trim()
    if (!trimmed) {
      deps.isRecallRefreshing.value = false
      deps.clearRecallVisibleProgressUi()
      deps.errorMessage.value = ''
      return
    }

    const requestId = deps.bumpRecallRequestId()
    // recallId 用于 SW 端 activeRecallId 追踪；同 source 新 recall 自动覆盖，旧 in-flight 早退。
    // 与 requestId 共用同一递增计数器（语义一致：UI 端「当前 recall」= SW 端「活动 recall」）。
    const recallId = `sp-${requestId}`
    const progressRequestId = `sp-${requestId}-${Date.now()}`
    // 显式 cancel 旧 in-flight（同 clue 重复 Enter / 改 clue 提交 / Side Panel 关闭）。
    // SW 端 setActiveRecall 已覆盖，但主动 cancel 让旧 LLM 在 guard 处更早返回。
    if (requestId > 1) {
      void cancelRecall({ source: 'sidepanel', recallId: `sp-${requestId - 1}` }).catch(() => {})
    }
    deps.errorMessage.value = ''
    /** 改发前先拍上一轮等待快照（startRecallVisibleProgressUi 会清进度态）。 */
    const supersedeWaitProgress =
      deps.recallProgressStartedAt.value > 0 ? deps.snapshotWaitProgress() : undefined
    deps.isRecallRefreshing.value = true
    // 新一轮：换 SANE 守卫（过期补位丢弃）；与进度 id 同值但生命周期独立
    deps.saneFusionGuardId.value = progressRequestId
    deps.setLastSaneTelemetryKey(null)
    deps.startRecallVisibleProgressUi(progressRequestId)
    const seedResult = recallOptions?.seedResult

    const priorUserUtterances = [...deps.dialogState.value.priorUserUtterances]
    // 跟进轮次：必须剥 Vue Proxy，否则 sendMessage structuredClone → DataCloneError
    const accumulated = deps.dialogState.value.accumulated
      ? toCloneableAccumulated(deps.dialogState.value.accumulated)
      : null
    const dismissedIds = [...deps.dialogState.value.dismissedIds]
    const priorConditions = [...deps.dialogState.value.conditions]
    const behaviorShownCount = deps.dialogState.value.behaviorShownCount ?? 0
    const contextStatusFields = deps.continuingContextStatus(
      priorUserUtterances,
      accumulated,
      dismissedIds
    )

    const priorCluePreview =
      priorUserUtterances.length > 0
        ? priorUserUtterances[priorUserUtterances.length - 1]
        : undefined
    deps.recallTelemetry.beginClue({
      clue: trimmed,
      ...(priorUserUtterances.length > 0 && priorCluePreview ? { priorCluePreview } : {}),
      ...(supersedeWaitProgress ? { supersedeWaitProgress } : {})
    })

    const activePageContextMode = deps.pageContextMode.value
    if (activePageContextMode !== 'none') {
      // 发送瞬间再读当前 Tab，避免开关展示的 host 已过期
      await deps.refreshPageContextDomain()
    }
    const hasDialogContext =
      priorUserUtterances.length > 0 ||
      accumulated ||
      dismissedIds.length > 0 ||
      priorConditions.length > 0 ||
      behaviorShownCount > 0
    const hasPageContext = activePageContextMode !== 'none'
    const hasSourceScope = deps.recallSourceScope.value !== 'all'
    try {
      const response = seedResult
        ? { ok: true as const, result: seedResult }
        : await recallWithClue({
            clue: trimmed,
            source: 'sidepanel',
            recallId,
            progressRequestId,
            ...(hasDialogContext || hasPageContext || hasSourceScope
              ? {
                  context: {
                    ...(priorUserUtterances.length > 0 ? { priorUserUtterances } : {}),
                    ...(accumulated ? { accumulated } : {}),
                    ...(dismissedIds.length > 0 ? { dismissedIds } : {}),
                    ...(priorConditions.length > 0 ? { conditions: priorConditions } : {}),
                    ...(behaviorShownCount > 0 ? { behaviorShownCount } : {}),
                    ...(deps.dialogState.value.activeReplyLanguage
                      ? { activeReplyLanguage: deps.dialogState.value.activeReplyLanguage }
                      : {}),
                    ...(hasPageContext
                      ? {
                          pageContextMode: activePageContextMode,
                          ...(deps.pageContextDomain.value
                            ? { currentTabDomain: deps.pageContextDomain.value }
                            : {})
                        }
                      : {}),
                    ...(hasSourceScope ? { sourceScope: deps.recallSourceScope.value } : {})
                  }
                }
              : {})
          })
      if (requestId !== deps.getRecallRequestId()) {
        return
      }
      /** finish 会清进度态；出结果前先拍快照供体验度量。 */
      const completedWaitProgress = deps.snapshotWaitProgress()
      deps.finishRecallVisibleProgressUi()
      if (requestId !== deps.getRecallRequestId()) {
        return
      }
      deps.isRecallRefreshing.value = false
      if (!response.ok) {
        // SW 返回 RECALL_FAILED：UI 侧能判离线则改用离线文案（handler 未必带 navigator）
        // 语音自动标志由 finally 清零
        deps.errorMessage.value = resolveRecallFailedResponseCopy({
          errorCode: response.errorCode,
          browserOnline: readBrowserOnline(),
          offlineMessage: t('popup_recall_failed_offline'),
          mappedErrorMessage: tRecallError(response.errorCode)
        })
        deps.conversationTurns.value.push(
          createAssistantTurn({
            id: deps.nextTurnId(),
            tone: 'error',
            text: deps.errorMessage.value,
            retryClue: trimmed,
            ...contextStatusFields
          })
        )
        return
      }

      applySidepanelRecallSuccess({
        result: response.result,
        trimmed,
        priorUserUtterances,
        dismissedIds,
        contextStatusFields,
        progressRequestId,
        completedWaitProgress,
        dialogState: deps.dialogState,
        consecutiveRecallMissCount: deps.consecutiveRecallMissCount,
        outcomeSession: deps.outcomeSession,
        conversationTurns: deps.conversationTurns,
        signedIn: deps.signedIn,
        aiFeaturesEnabled: deps.aiFeaturesEnabled,
        vaultState: deps.vaultState,
        voiceOpenAutoOpenAfterResult: deps.voiceOpenAutoOpenAfterResult,
        portraitPanelRef: deps.portraitPanelRef,
        recallTelemetry: deps.recallTelemetry,
        collectResultIdsFromRecall: deps.collectResultIdsFromRecall,
        resolveMissAssistantCopy: deps.resolveMissAssistantCopy,
        nextTurnId: deps.nextTurnId,
        getLastSaneTelemetryKey: deps.getLastSaneTelemetryKey,
        setLastSaneTelemetryKey: deps.setLastSaneTelemetryKey
      })

      void deps.probeMemoryVault()
      void nextTick(() => {
        deps.clueInputRef.value?.focus()
      })
    } catch {
      if (requestId !== deps.getRecallRequestId()) {
        return
      }
      deps.finishRecallVisibleProgressUi()
      if (requestId !== deps.getRecallRequestId()) {
        return
      }
      deps.isRecallRefreshing.value = false
      // catch 路径：sendMessage 抛错；能判离线则说离线，否则收紧后的通用服务失败
      // 语音自动标志由 finally 清零（含 requestId 过期早退）
      deps.errorMessage.value = resolveRecallThrownCopy({
        browserOnline: readBrowserOnline(),
        offlineMessage: t('popup_recall_failed_offline'),
        onlineFailedMessage: t('popup_recall_failed')
      })
      deps.conversationTurns.value.push(
        createAssistantTurn({
          id: deps.nextTurnId(),
          tone: 'error',
          text: deps.errorMessage.value,
          retryClue: trimmed,
          ...contextStatusFields
        })
      )
      void nextTick(() => {
        deps.clueInputRef.value?.focus()
      })
    } finally {
      // 单一清零入口（finally）：成功开页 / 失败 / 过期早退均清，防污染后续手动输入
      deps.clearVoiceRecallAutoFlags()
    }
  }
}
