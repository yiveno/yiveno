import type {
  BackgroundMessage,
  BackgroundMessageResponse
} from '@/core/messaging/background-messages'
import { isBackgroundScopedMessage } from '@/core/messaging/background-messages'
import { ensureBackgroundBootstrapped } from '@/background/bootstrap-ready'
import { handleDebugBackgroundMessage } from '@/dev/probe/debug-dev-handler'
import {
  parseNavigateActiveTabPayload,
  parseOpenRecallShellPayload
} from '@/core/messaging/commands-messages'
import {
  handleAuthSignIn,
  handleAuthConnectWebsite,
  handleAuthSignOut,
  handleAckPrivacyNotice,
  handleClearLocalMemory,
  handleClearLocalRecallAdaptation,
  handleDeleteCloudMemory,
  handleDeleteAccount,
  handleExportLocalMemory,
  handleEnsureTrialTokenBackground,
  handleGetAuthState,
  handleGetLoginMigrationStatus,
  handleProbeWebsiteSignedIn,
  handleGetSubscriptionStatus,
  handleGetSyncStatus,
  handleRefreshAuthProfile,
  handleResolveLoginMigration,
  handleIncrementalMemorySync,
  handleSetSyncEnabled,
  handleSetMcpReadOnly
} from '@/background/handlers/account-sync-handler'
import {
  handleCreateBillingPortalSession,
  handleListAccountDevices,
  handleRenameAccountDevice,
  handleRevokeAccountDevice
} from '@/background/handlers/account-devices-handlers'
import {
  handleGetPreferredName,
  handleUpdatePreferredName
} from '@/background/handlers/account-preferred-name-handlers'
import {
  handleClearAllPortraitUnderstanding,
  handleCreateUserPreference,
  handleDeletePortraitUnderstanding,
  handleDeleteUserPreference,
  handleExportPersonalization,
  handleListPortraitUnderstanding,
  handleListUserPreferences,
  handleOptimizePreferenceText,
  handleParsePreferenceImport,
  handleUpdateUserPreference
} from '@/background/handlers/preference-handler'
import {
  handleGetExtensionCommands,
  handleNavigateActiveTab,
  handleOpenChromeShortcutsPage,
  handleOpenRecallShell
} from '@/background/handlers/commands-handler'
import {
  handleClearBehaviorHistory,
  handleEnsureChromeBookmarksImported,
  handleGetBehaviorHistoryImportStatus,
  handleGetBookmarkVaultTree,
  handleGetChromeBookmarkImportStatus,
  handleGetColdStartStatus,
  handleGenerateGettingStartedClueSamples,
  handleGetBookmarkSyncStaleness,
  handleImportBehaviorHistory,
  handleImportLocalMemory
} from '@/background/handlers/import-handler'
import { parseGetBookmarkVaultTreePayload } from '@/core/messaging/import-messages'
import { handleMcpRecallEvidence } from '@/background/handlers/mcp-handler'
import {
  handleCaptureEchoOpenClicked,
  handleCaptureEchoShown,
  handleResolveCaptureEcho
} from '@/background/handlers/capture-echo-handler'
import { handleSelectionFindClicked } from '@/background/handlers/selection-find-handler'
import {
  handleCaptureManualTextExcerpt,
  handleRetryExcerptMediaRef,
  handleGetExcerptMediaRepairInventory,
  handleStartExcerptMediaRepair,
  handleGetExcerptMediaRepairProgress,
  handleCancelExcerptMediaRepair,
  handleGetMemoryMediaUsage,
  handleClearPagePreviewCache,
  handleCaptureRegionPreview,
  handleCaptureTextExcerpt,
  handleDeleteMemoryItem,
  handleGetMemoryItem,
  handleGetPagePreview,
  handleGetRegionPreview,
  handleListMemoryItems,
  handleListAutoExtractIndex,
  handleSearchVaultItems,
  handleExportDetailExport,
  handleRecordMemoryOpen,
  handleRecordRecallDismiss,
  handleRecordRecallSettle,
  handleUpdateMemoryNote,
  handleUpdateMemoryTitle,
  handleCompleteManualExcerptTitle,
  handleListNoteEntries,
  handleAddNoteEntry,
  handleUpdateNoteEntry,
  handleDeleteNoteEntry
} from '@/background/handlers/memory-handler'
import {
  handleGetRecallPageContext,
  handleRecallCancel,
  handleRecallWithClue
} from '@/background/handlers/recall-handler'
import {
  handleGeneratePortraitClusters,
  handleGeneratePortraitNarrative,
  handleGetPortraitSummary,
  handlePortraitApproveFact,
  handlePortraitDeclineFact,
  handlePortraitPromoteOnConfirm,
  handlePortraitRefuteOnDismiss
} from '@/background/handlers/portrait-handler'
import { handleResolveClueUrlDisplay } from '@/background/handlers/resolve-clue-url-display'
import {
  handleGetAiHostedQuota,
  handleGetUserSettings,
  handleUpdateUserSettings
} from '@/background/handlers/settings-handler'
import {
  handleDeleteDualThreadContributedSketches,
  handleGetDualThreadLearningStatus,
  handleMaybeUploadDualThreadSketch
} from '@/background/handlers/dual-thread-handler'
import { handleGetDailyReview } from '@/background/handlers/daily-review-handler'
import { flowFail, flowOk, flowStart } from '@/infrastructure/logging/flow-log'
import { logger } from '@/infrastructure/logging/logger'

/**
 * 将 sender.tab 的 tabId/windowId 并入 CAPTURE payload（payload 已有则保留）。
 * 划词浮层发消息时 content script 通常无 windowId；SW 侧从 sender 补全。
 */
function mergeCapturePreviewTabContext(
  payload: unknown,
  sender?: chrome.runtime.MessageSender
): unknown {
  if (payload === null || typeof payload !== 'object' || Array.isArray(payload)) {
    return payload
  }
  const base = payload as Record<string, unknown>
  const tabId =
    typeof base.tabId === 'number'
      ? base.tabId
      : typeof sender?.tab?.id === 'number'
        ? sender.tab.id
        : undefined
  const windowId =
    typeof base.windowId === 'number'
      ? base.windowId
      : typeof sender?.tab?.windowId === 'number'
        ? sender.tab.windowId
        : undefined
  if (tabId === undefined && windowId === undefined) {
    return payload
  }
  return {
    ...base,
    ...(tabId !== undefined ? { tabId } : {}),
    ...(windowId !== undefined ? { windowId } : {})
  }
}

async function dispatchBackgroundMessage(
  message: BackgroundMessage,
  sender?: chrome.runtime.MessageSender
): Promise<BackgroundMessageResponse> {
  // 探活 PING 不阻塞；开 Side Panel 亦不可 await bootstrap（会丢掉用户手势）
  if (message.type !== 'PING' && message.type !== 'OPEN_RECALL_SHELL') {
    await ensureBackgroundBootstrapped()
  }

  switch (message.type) {
    case 'PING':
      return { ok: true }
    case 'AUTH_SIGN_IN':
      return handleAuthSignIn()
    case 'AUTH_CONNECT_WEBSITE':
      return handleAuthConnectWebsite()
    case 'AUTH_SIGN_OUT':
      return handleAuthSignOut(message.payload.mode, {
        deleteLocalExcerpts: message.payload.deleteLocalExcerpts === true
      })
    case 'GET_AUTH_STATE':
      return handleGetAuthState()
    case 'ENSURE_TRIAL_TOKEN_BACKGROUND':
      return handleEnsureTrialTokenBackground()
    case 'PROBE_WEBSITE_SIGNED_IN':
      return handleProbeWebsiteSignedIn()
    case 'GET_SUBSCRIPTION_STATUS':
      return handleGetSubscriptionStatus(message.payload)
    case 'LIST_ACCOUNT_DEVICES':
      return handleListAccountDevices()
    case 'RENAME_ACCOUNT_DEVICE':
      return handleRenameAccountDevice(message.payload)
    case 'REVOKE_ACCOUNT_DEVICE':
      return handleRevokeAccountDevice(message.payload)
    case 'CREATE_BILLING_PORTAL_SESSION':
      return handleCreateBillingPortalSession()
    case 'GET_PREFERRED_NAME':
      return handleGetPreferredName(
        (message as { payload?: { refresh?: boolean; forceReason?: string } }).payload
      )
    case 'UPDATE_PREFERRED_NAME':
      return handleUpdatePreferredName(message.payload)
    case 'REFRESH_AUTH_PROFILE':
      return handleRefreshAuthProfile()
    case 'GET_SYNC_STATUS':
      return handleGetSyncStatus(
        message.payload?.includeRemote === false ? { includeRemote: false } : undefined
      )
    case 'GET_LOGIN_MIGRATION_STATUS':
      return handleGetLoginMigrationStatus()
    case 'RESOLVE_LOGIN_MIGRATION':
      return handleResolveLoginMigration(message.payload.action)
    case 'SET_SYNC_ENABLED':
      return handleSetSyncEnabled(message.payload.enabled)
    case 'SET_MCP_READ_ONLY':
      return handleSetMcpReadOnly(message.payload.enabled)
    case 'RUN_INCREMENTAL_MEMORY_SYNC':
      return handleIncrementalMemorySync()
    case 'ACK_PRIVACY_NOTICE':
      return handleAckPrivacyNotice()
    case 'DELETE_CLOUD_MEMORY':
      return handleDeleteCloudMemory()
    case 'DELETE_ACCOUNT':
      return handleDeleteAccount()
    case 'EXPORT_LOCAL_MEMORY':
      return handleExportLocalMemory()
    case 'LIST_USER_PREFERENCES':
      return handleListUserPreferences()
    case 'CREATE_USER_PREFERENCE':
      return handleCreateUserPreference(message.payload)
    case 'UPDATE_USER_PREFERENCE':
      return handleUpdateUserPreference(message.payload)
    case 'DELETE_USER_PREFERENCE':
      return handleDeleteUserPreference(message.payload)
    case 'LIST_PORTRAIT_UNDERSTANDING':
      return handleListPortraitUnderstanding()
    case 'DELETE_PORTRAIT_UNDERSTANDING':
      return handleDeletePortraitUnderstanding(message.payload)
    case 'CLEAR_ALL_PORTRAIT_UNDERSTANDING':
      return handleClearAllPortraitUnderstanding()
    case 'PARSE_PREFERENCE_IMPORT':
      return handleParsePreferenceImport(message.payload)
    case 'OPTIMIZE_PREFERENCE_TEXT':
      return handleOptimizePreferenceText(message.payload)
    case 'EXPORT_PERSONALIZATION':
      return handleExportPersonalization(message.payload)
    case 'CLEAR_LOCAL_MEMORY':
      return handleClearLocalMemory()
    case 'CLEAR_LOCAL_RECALL_ADAPTATION':
      return handleClearLocalRecallAdaptation()
    case 'CAPTURE_TEXT_EXCERPT':
      return handleCaptureTextExcerpt(mergeCapturePreviewTabContext(message.payload, sender))
    case 'CAPTURE_MANUAL_TEXT_EXCERPT':
      return handleCaptureManualTextExcerpt(message.payload)
    case 'RETRY_EXCERPT_MEDIA_REF':
      return handleRetryExcerptMediaRef(message.payload)
    case 'GET_EXCERPT_MEDIA_REPAIR_INVENTORY':
      return handleGetExcerptMediaRepairInventory(message.payload)
    case 'START_EXCERPT_MEDIA_REPAIR':
      return handleStartExcerptMediaRepair()
    case 'GET_EXCERPT_MEDIA_REPAIR_PROGRESS':
      return handleGetExcerptMediaRepairProgress()
    case 'CANCEL_EXCERPT_MEDIA_REPAIR':
      return handleCancelExcerptMediaRepair()
    case 'GET_MEMORY_MEDIA_USAGE':
      return handleGetMemoryMediaUsage()
    case 'CLEAR_PAGE_PREVIEW_CACHE':
      return handleClearPagePreviewCache()
    case 'LIST_MEMORY_ITEMS':
      return handleListMemoryItems(message.payload)
    case 'LIST_AUTO_EXTRACT_INDEX':
      return handleListAutoExtractIndex()
    case 'SEARCH_VAULT_ITEMS':
      return handleSearchVaultItems(message.payload)
    case 'GET_MEMORY_ITEM':
      return handleGetMemoryItem(message.payload)
    case 'DELETE_MEMORY_ITEM':
      return handleDeleteMemoryItem(message.payload)
    case 'UPDATE_MEMORY_NOTE':
      return handleUpdateMemoryNote(message.payload)
    case 'UPDATE_MEMORY_TITLE':
      return handleUpdateMemoryTitle(message.payload)
    case 'COMPLETE_MANUAL_EXCERPT_TITLE':
      return handleCompleteManualExcerptTitle(message.payload)
    case 'LIST_NOTE_ENTRIES':
      return handleListNoteEntries(message.payload)
    case 'ADD_NOTE_ENTRY':
      return handleAddNoteEntry(message.payload)
    case 'UPDATE_NOTE_ENTRY':
      return handleUpdateNoteEntry(message.payload)
    case 'DELETE_NOTE_ENTRY':
      return handleDeleteNoteEntry(message.payload)
    case 'RECORD_MEMORY_OPEN':
      return handleRecordMemoryOpen(message.payload)
    case 'RECORD_RECALL_DISMISS':
      return handleRecordRecallDismiss(message.payload)
    case 'RECORD_RECALL_SETTLE':
      return handleRecordRecallSettle(message.payload)
    case 'EXPORT_DETAIL_EXPORT':
      return handleExportDetailExport(message.payload)
    case 'GET_PAGE_PREVIEW':
      return handleGetPagePreview(message.payload)
    case 'GET_REGION_PREVIEW':
      return handleGetRegionPreview(message.payload)
    case 'CAPTURE_REGION_PREVIEW':
      return handleCaptureRegionPreview(mergeCapturePreviewTabContext(message.payload, sender))
    case 'RESOLVE_CAPTURE_ECHO':
      return handleResolveCaptureEcho(message.payload)
    case 'CAPTURE_ECHO_SHOWN':
      return handleCaptureEchoShown(message.payload)
    case 'CAPTURE_ECHO_OPEN_CLICKED':
      return handleCaptureEchoOpenClicked(message.payload)
    case 'SELECTION_FIND_CLICKED':
      return handleSelectionFindClicked(message.payload)
    case 'RECALL_WITH_CLUE':
      return handleRecallWithClue(message.payload)
    case 'PORTRAIT_PROMOTE_ON_CONFIRM':
      return handlePortraitPromoteOnConfirm(message.payload)
    case 'PORTRAIT_REFUTE_ON_DISMISS':
      return handlePortraitRefuteOnDismiss(message.payload)
    case 'PORTRAIT_APPROVE_FACT':
      return handlePortraitApproveFact(message.payload)
    case 'PORTRAIT_DECLINE_FACT':
      return handlePortraitDeclineFact(message.payload)
    case 'GET_PORTRAIT_SUMMARY':
      return handleGetPortraitSummary()
    case 'GENERATE_PORTRAIT_CLUSTERS':
      return handleGeneratePortraitClusters(message.payload)
    case 'GENERATE_PORTRAIT_NARRATIVE':
      return handleGeneratePortraitNarrative(message.payload)
    case 'RECALL_CANCEL':
      return handleRecallCancel(message.payload)
    case 'GET_RECALL_PAGE_CONTEXT':
      return handleGetRecallPageContext()
    case 'RESOLVE_CLUE_URL_DISPLAY':
      return handleResolveClueUrlDisplay(message.payload)
    case 'MCP_RECALL_EVIDENCE':
      return handleMcpRecallEvidence(message.payload)
    case 'GET_CHROME_BOOKMARK_IMPORT_STATUS':
      return handleGetChromeBookmarkImportStatus()
    case 'ENSURE_CHROME_BOOKMARKS_IMPORTED':
      return handleEnsureChromeBookmarksImported()
    case 'GET_BEHAVIOR_HISTORY_IMPORT_STATUS':
      return handleGetBehaviorHistoryImportStatus()
    case 'IMPORT_BEHAVIOR_HISTORY':
      return handleImportBehaviorHistory()
    case 'CLEAR_BEHAVIOR_HISTORY':
      return handleClearBehaviorHistory()
    case 'GET_COLD_START_STATUS':
      return handleGetColdStartStatus()
    case 'GENERATE_GETTING_STARTED_CLUE_SAMPLES':
      return handleGenerateGettingStartedClueSamples(message.payload)
    case 'IMPORT_LOCAL_MEMORY':
      return handleImportLocalMemory(message.payload)
    case 'GET_BOOKMARK_SYNC_STALENESS':
      return handleGetBookmarkSyncStaleness()
    case 'GET_BOOKMARK_VAULT_TREE':
      return handleGetBookmarkVaultTree(parseGetBookmarkVaultTreePayload(message.payload))
    case 'GET_EXTENSION_COMMANDS':
      return handleGetExtensionCommands()
    case 'OPEN_CHROME_SHORTCUTS_PAGE':
      return handleOpenChromeShortcutsPage()
    case 'OPEN_RECALL_SHELL':
      return handleOpenRecallShell(
        {
          ...(typeof sender?.tab?.id === 'number' ? { tabId: sender.tab.id } : {}),
          ...(typeof sender?.tab?.windowId === 'number' ? { windowId: sender.tab.windowId } : {})
        },
        parseOpenRecallShellPayload(message.payload)
      )
    case 'NAVIGATE_ACTIVE_TAB':
      return handleNavigateActiveTab(parseNavigateActiveTabPayload(message.payload))
    case 'GET_USER_SETTINGS':
      return handleGetUserSettings()
    case 'UPDATE_USER_SETTINGS':
      return handleUpdateUserSettings(message.payload)
    case 'GET_AI_HOSTED_QUOTA':
      return handleGetAiHostedQuota(message.payload)
    case 'GET_DUAL_THREAD_LEARNING_STATUS':
      return handleGetDualThreadLearningStatus()
    case 'DELETE_DUAL_THREAD_CONTRIBUTED_SKETCHES':
      return handleDeleteDualThreadContributedSketches()
    case 'MAYBE_UPLOAD_DUAL_THREAD_SKETCH':
      return handleMaybeUploadDualThreadSketch()
    case 'GET_DAILY_REVIEW':
      return handleGetDailyReview()
    case 'DEV_SEED_RECALL_PROBE':
    case 'DEV_PURGE_PROBE_NOISE':
    case 'DEV_PROBE_CLEANUP':
    case 'DEV_BACKDATE_MEMORY_SAVED_AT':
    case 'DEV_PROBE_VAULT_SNAPSHOT':
    case 'DEV_PROBE_INSPECT_MEMORY':
    case 'DEV_LIST_PROBE_FIXTURES':
    case 'DEV_COLD_MEMORY_IMPACT':
    case 'DEV_COLD_MEMORY_LATENCY':
    case 'DEV_RUN_PROBE_BATCH':
    case 'DEV_GET_PROBE_BATCH_PROGRESS':
    case 'DEV_LIST_PROBE_RUNS':
    case 'DEV_EXPORT_PROBE_RUN_HISTORY':
    case 'DEV_GET_PROBE_RUN':
    case 'DEV_DIFF_PROBE_RUNS':
    case 'DEV_PROBE_SEED_ASSERT':
    case 'DEV_PROBE_USERSIM_IMPORT':
    case 'DEV_PROBE_SAMPLE':
    case 'DEV_PROBE_SET_WRITE_TOKEN':
    case 'DEV_PROBE_CLEAR_WRITE_TOKEN':
    case 'DEV_PROBE_HAS_WRITE_TOKEN':
    case 'DEV_PROBE_TRIGGER_SYNTHETIC':
    case 'DEV_PROBE_GET_FLUSH_STATUS':
    case 'DEV_PROBE_RESET_BASELINE':
    case 'DEV_PROBE_UNDERSTAND_DECOMPOSE': {
      // 扩展 SW 禁止动态 import()（HTML 规范）；须静态 import + prod stub。
      if (!import.meta.env.DEV) {
        return {
          ok: false,
          errorCode: 'DEV_ONLY',
          error: `${message.type} 仅开发构建可用`
        }
      }
      return handleDebugBackgroundMessage(message)
    }
    default:
      logger.warn('Msg', '未知消息类型', {
        type: (message as { type: string }).type
      })
      return {
        ok: false,
        errorCode: 'UNKNOWN_MESSAGE_TYPE',
        error: `未知消息类型: ${(message as { type: string }).type}`
      }
  }
}

/**
 * 处理 scope=background 的扩展消息（Side Panel / Settings 等）。
 * 异步 handler 需返回 true 以保持 sendResponse 通道。
 */
export function handleBackgroundMessage(
  message: unknown,
  sendResponse: (response: BackgroundMessageResponse) => void,
  sender?: chrome.runtime.MessageSender
): boolean {
  if (!isBackgroundScopedMessage(message)) {
    return false
  }

  const typed = message as BackgroundMessage
  // 冷启动 / 书签导入状态轮询高频成功读不打 Msg start/ok，失败仍 flowFail
  const quietStatusPoll =
    typed.type === 'GET_COLD_START_STATUS' || typed.type === 'GET_CHROME_BOOKMARK_IMPORT_STATUS'
  const startedAt = quietStatusPoll
    ? Date.now()
    : flowStart('Msg', 'background 消息', { type: typed.type })

  void dispatchBackgroundMessage(typed, sender)
    .then(response => {
      if (!quietStatusPoll) {
        const ok = 'ok' in response ? response.ok : undefined
        flowOk('Msg', 'background 消息', startedAt, {
          type: typed.type,
          ok,
          ...(!ok && 'errorCode' in response ? { errorCode: response.errorCode } : {})
        })
      }
      sendResponse(response)
    })
    .catch(error => {
      flowFail('Msg', 'background 消息', startedAt, error, { type: typed.type })
      sendResponse({
        ok: false,
        errorCode: 'MESSAGE_HANDLER_FAILED',
        ...(error instanceof Error ? { error: error.message } : {})
      })
    })

  return true
}
