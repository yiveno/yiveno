/**
 * Background 消息单点注册表：每型一行 { type, requestSchema, handler }。
 * message-handler 查表派发；契约测校验型集与 Zod 覆盖。
 */
import { z } from 'zod'

import type { BackgroundMessageResponse } from '@/core/messaging/background-messages'
import { BACKGROUND_MESSAGE_SCOPE } from '@/core/messaging/constants'
import type { DebugBackgroundMessage } from '@/core/messaging/debug-messages'
import {
  parseAuthSignOutPayload,
  parseGetPreferredNamePayload,
  parseGetSubscriptionStatusPayload,
  parseGetSyncStatusPayload,
  parseRenameAccountDevicePayload,
  parseResolveLoginMigrationPayload,
  parseRevokeAccountDevicePayload,
  parseRunIncrementalMemorySyncPayload,
  parseSetMcpReadOnlyPayload,
  parseSetSyncEnabledPayload,
  parseUpdatePreferredNamePayload
} from '@/core/messaging/account-sync-messages'
import {
  parseNavigateActiveTabPayload,
  parseOpenRecallShellPayload,
  parseOpenSourceAndLocateExcerptPayload
} from '@/core/messaging/commands-messages'
import {
  parseBackdateMemorySavedAtPayload,
  parseColdMemoryLatencyPayload,
  parseDiffProbeRunsPayload,
  parseGetProbeRunPayload,
  parseInspectMemoryPayload,
  parseListProbeFixturesPayload,
  parseProbeCleanupPayload,
  parseProbeSamplePayload,
  parseProbeSetWriteTokenPayload,
  parseProbeUsersimImportPayload,
  parseRunProbeBatchPayload,
  parseSeedRecallProbePayload,
  parseUnderstandDecomposePayload
} from '@/core/messaging/debug-messages'
import {
  parseGenerateGettingStartedClueSamplesPayload,
  parseGetBookmarkVaultTreePayload,
  parseImportLocalMemoryPayload
} from '@/core/messaging/import-messages'
import { parseMcpRecallEvidencePayload } from '@/core/messaging/mcp-messages'
import {
  parseAddNoteEntryPayload,
  parseCaptureEchoOpenClickedPayload,
  parseCaptureEchoShownPayload,
  parseCaptureManualTextExcerptPayload,
  parseCaptureRegionPreviewPayload,
  parseCaptureTextExcerptPayload,
  parseCompleteManualExcerptTitlePayload,
  parseCountVaultBatchSelectionPayload,
  parseDeleteMemoryItemPayload,
  parseDeleteMemoryItemsBatchPayload,
  parseDeleteNoteEntryPayload,
  parseDeleteVaultBatchSelectionChunkPayload,
  parseExportDetailExportPayload,
  parseGetExcerptMediaRepairInventoryPayload,
  parseGetMemoryItemPayload,
  parseGetPagePreviewPayload,
  parseGetRegionPreviewPayload,
  parseKickMediaByteDownloadPayload,
  parseListMemoryItemsPayload,
  parseListNoteEntriesPayload,
  parseListSelectableExcerptIdsPayload,
  parseListVaultUnionPagePayload,
  parseRecordMemoryOpenPayload,
  parseRecordRecallDismissPayload,
  parseRecordRecallSettlePayload,
  parseResolveCaptureEchoPayload,
  parseRetryExcerptMediaRefPayload,
  parseSearchVaultItemsPayload,
  parseSelectionFindClickedPayload,
  parseUpdateMemoryNotePayload,
  parseUpdateMemoryTitlePayload,
  parseUpdateNoteEntryPayload
} from '@/core/messaging/memory-messages'
import {
  parseCreateUserPreferencePayload,
  parseDeletePortraitUnderstandingPayload,
  parseDeleteUserPreferencePayload,
  parseExportPersonalizationPayload,
  parseOptimizePreferenceTextPayload,
  parseParsePreferenceImportPayload,
  parseUpdateUserPreferencePayload
} from '@/core/messaging/preference-messages'
import {
  parseGeneratePortraitClustersPayload,
  parseGeneratePortraitNarrativePayload,
  parsePortraitFactIdPayload,
  parsePortraitPromotePayload,
  parsePortraitRefutePayload,
  parseRecallCancelPayload,
  parseRecallWithCluePayload,
  parseResolveClueUrlDisplayPayload
} from '@/core/messaging/recall-messages'
import {
  parseGetAiHostedQuotaPayload,
  parseUpdateUserSettingsPayload
} from '@/core/messaging/settings-messages'
import { handleDebugBackgroundMessage } from '@/infrastructure/debug/probe/debug-dev-handler'
import {
  handleAuthSignIn,
  handleAuthSignOut,
  handleEnsureTrialTokenBackground,
  handleGetAuthState,
  handleRefreshAuthProfile
} from '@/background/handlers/account-auth-handlers'
import { handleSetMcpReadOnly } from '@/background/handlers/account-mcp-handlers'
import { handleSetSyncEnabled } from '@/background/handlers/account-sync-enable-handlers'
import { handleIncrementalMemorySync } from '@/background/handlers/account-sync-incremental-wrap-handlers'
import { handleGetSyncStatus } from '@/background/handlers/account-sync-status-handlers'
import {
  handleAckPrivacyNotice,
  handleClearLocalMemory,
  handleClearLocalRecallAdaptation,
  handleDeleteAccount,
  handleDeleteCloudMemory,
  handleExportLocalMemory,
  handleGetLoginMigrationStatus,
  handleGetSubscriptionStatus,
  handleResolveLoginMigration
} from '@/background/handlers/account-vault-handlers'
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
  handleCaptureEchoOpenClicked,
  handleCaptureEchoShown,
  handleResolveCaptureEcho
} from '@/background/handlers/capture-echo-handler'
import {
  handleGetExtensionCommands,
  handleNavigateActiveTab,
  handleOpenChromeShortcutsPage,
  handleOpenRecallShell,
  handleOpenSourceAndLocateExcerpt
} from '@/background/handlers/commands-handler'
import { handleGetDailyReview } from '@/background/handlers/daily-review-handler'
import {
  handleDeleteDualThreadContributedSketches,
  handleGetDualThreadLearningStatus,
  handleMaybeUploadDualThreadSketch
} from '@/background/handlers/dual-thread-handler'
import {
  handleClearBehaviorHistory,
  handleEnsureChromeBookmarksImported,
  handleGenerateGettingStartedClueSamples,
  handleGetBehaviorHistoryImportStatus,
  handleGetBookmarkSyncStaleness,
  handleGetBookmarkVaultTree,
  handleGetChromeBookmarkImportStatus,
  handleGetColdStartStatus,
  handleImportBehaviorHistory,
  handleImportLocalMemory
} from '@/background/handlers/import-handler'
import { handleMcpRecallEvidence } from '@/background/handlers/mcp-handler'
import {
  handleAddNoteEntry,
  handleCancelExcerptMediaRepair,
  handleCaptureManualTextExcerpt,
  handleCaptureRegionPreview,
  handleCaptureTextExcerpt,
  handleClearPagePreviewCache,
  handleCompleteManualExcerptTitle,
  handleBumpMemoryVaultRevision,
  handleCountVaultBatchSelection,
  handleDeleteMemoryItem,
  handleDeleteMemoryItemsBatch,
  handleDeleteNoteEntry,
  handleDeleteVaultBatchSelectionChunk,
  handleExportDetailExport,
  handleGetExcerptMediaRepairInventory,
  handleGetExcerptMediaRepairProgress,
  handleGetMemoryItem,
  handleGetMemoryMediaUsage,
  handleGetPagePreview,
  handleGetRegionPreview,
  handleKickMediaByteDownload,
  handleListAutoExtractIndex,
  handleListMemoryItems,
  handleListNoteEntries,
  handleListSelectableExcerptIds,
  handleListVaultUnionPage,
  handleRecordMemoryOpen,
  handleRecordRecallDismiss,
  handleRecordRecallSettle,
  handleRetryExcerptMediaRef,
  handleSearchVaultItems,
  handleStartExcerptMediaRepair,
  handleUpdateMemoryNote,
  handleUpdateMemoryTitle,
  handleUpdateNoteEntry
} from '@/background/handlers/memory-handler'
import {
  handleGeneratePortraitClusters,
  handleGeneratePortraitNarrative,
  handleGetPortraitSummary,
  handlePortraitApproveFact,
  handlePortraitDeclineFact,
  handlePortraitPromoteOnConfirm,
  handlePortraitRefuteOnDismiss
} from '@/background/handlers/portrait-handler'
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
  handleGetRecallPageContext,
  handleRecallCancel,
  handleRecallWithClue
} from '@/background/handlers/recall-handler'
import { handleResolveClueUrlDisplay } from '@/background/handlers/resolve-clue-url-display'
import { handleSelectionFindClicked } from '@/background/handlers/selection-find-handler'
import {
  handleGetAiHostedQuota,
  handleGetUserSettings,
  handleUpdateUserSettings
} from '@/background/handlers/settings-handler'

/** handler 上下文（sender 用于开壳 / Capture 补 tab）。 */
export type MessageHandlerContext = {
  sender?: chrome.runtime.MessageSender
}

/** 单型注册行。 */
export type MessageMapEntry = {
  type: string
  requestSchema: z.ZodType
  handler: (payload: unknown, ctx: MessageHandlerContext) => Promise<BackgroundMessageResponse>
  /** true：不 await ensureBackgroundBootstrapped（手势门） */
  skipBootstrap?: boolean
}

/** 无 payload：消息不得带 payload，或 payload 必须为 undefined。 */
export const noPayloadSchema = z.undefined()

/** 把既有 parse*Payload 包成 Zod（失败走 ZodIssue）。 */
export function schemaFromParse<T>(parse: (value: unknown) => T): z.ZodType<T> {
  return z.unknown().transform((value, ctx) => {
    try {
      return parse(value)
    } catch (error) {
      ctx.addIssue({
        code: 'custom',
        message: error instanceof Error ? error.message : 'invalid payload'
      })
      return z.NEVER
    }
  })
}

function entry<T>(
  type: string,
  requestSchema: z.ZodType<T>,
  handler: (payload: T, ctx: MessageHandlerContext) => Promise<BackgroundMessageResponse>,
  skipBootstrap?: boolean
): MessageMapEntry {
  const wrapped: MessageMapEntry['handler'] = (payload, ctx) => handler(payload as T, ctx)
  return skipBootstrap === true
    ? { type, requestSchema, handler: wrapped, skipBootstrap: true }
    : { type, requestSchema, handler: wrapped }
}

/** Background 消息注册表（生产剥离 DEV_*；DEV/vitest 下为全量）。 */
export const MESSAGE_MAP: Record<string, MessageMapEntry> = {
  PING: entry('PING', noPayloadSchema, async () => ({ ok: true as const }), true),
  AUTH_SIGN_IN: entry('AUTH_SIGN_IN', noPayloadSchema, async () => handleAuthSignIn()),
  AUTH_SIGN_OUT: entry('AUTH_SIGN_OUT', schemaFromParse(parseAuthSignOutPayload), async payload =>
    handleAuthSignOut(
      (payload as { mode: Parameters<typeof handleAuthSignOut>[0]; deleteLocalExcerpts?: boolean })
        .mode,
      {
        deleteLocalExcerpts:
          (payload as { deleteLocalExcerpts?: boolean }).deleteLocalExcerpts === true
      }
    )
  ),
  GET_AUTH_STATE: entry('GET_AUTH_STATE', noPayloadSchema, async () => handleGetAuthState()),
  ENSURE_TRIAL_TOKEN_BACKGROUND: entry('ENSURE_TRIAL_TOKEN_BACKGROUND', noPayloadSchema, async () =>
    handleEnsureTrialTokenBackground()
  ),
  GET_SUBSCRIPTION_STATUS: entry(
    'GET_SUBSCRIPTION_STATUS',
    schemaFromParse(parseGetSubscriptionStatusPayload),
    async payload =>
      handleGetSubscriptionStatus(payload as Parameters<typeof handleGetSubscriptionStatus>[0])
  ),
  LIST_ACCOUNT_DEVICES: entry('LIST_ACCOUNT_DEVICES', noPayloadSchema, async () =>
    handleListAccountDevices()
  ),
  RENAME_ACCOUNT_DEVICE: entry(
    'RENAME_ACCOUNT_DEVICE',
    schemaFromParse(parseRenameAccountDevicePayload),
    async payload =>
      handleRenameAccountDevice(payload as Parameters<typeof handleRenameAccountDevice>[0])
  ),
  REVOKE_ACCOUNT_DEVICE: entry(
    'REVOKE_ACCOUNT_DEVICE',
    schemaFromParse(parseRevokeAccountDevicePayload),
    async payload =>
      handleRevokeAccountDevice(payload as Parameters<typeof handleRevokeAccountDevice>[0])
  ),
  CREATE_BILLING_PORTAL_SESSION: entry('CREATE_BILLING_PORTAL_SESSION', noPayloadSchema, async () =>
    handleCreateBillingPortalSession()
  ),
  GET_PREFERRED_NAME: entry(
    'GET_PREFERRED_NAME',
    schemaFromParse(parseGetPreferredNamePayload),
    async payload => handleGetPreferredName(payload as Parameters<typeof handleGetPreferredName>[0])
  ),
  UPDATE_PREFERRED_NAME: entry(
    'UPDATE_PREFERRED_NAME',
    schemaFromParse(parseUpdatePreferredNamePayload),
    async payload =>
      handleUpdatePreferredName(payload as Parameters<typeof handleUpdatePreferredName>[0])
  ),
  REFRESH_AUTH_PROFILE: entry('REFRESH_AUTH_PROFILE', noPayloadSchema, async () =>
    handleRefreshAuthProfile()
  ),
  GET_SYNC_STATUS: entry(
    'GET_SYNC_STATUS',
    schemaFromParse(parseGetSyncStatusPayload),
    async payload =>
      handleGetSyncStatus(
        (payload as { includeRemote?: boolean } | undefined)?.includeRemote === false
          ? { includeRemote: false }
          : undefined
      )
  ),
  GET_LOGIN_MIGRATION_STATUS: entry('GET_LOGIN_MIGRATION_STATUS', noPayloadSchema, async () =>
    handleGetLoginMigrationStatus()
  ),
  RESOLVE_LOGIN_MIGRATION: entry(
    'RESOLVE_LOGIN_MIGRATION',
    schemaFromParse(parseResolveLoginMigrationPayload),
    async payload =>
      handleResolveLoginMigration(
        (payload as { action: Parameters<typeof handleResolveLoginMigration>[0] }).action
      )
  ),
  SET_SYNC_ENABLED: entry(
    'SET_SYNC_ENABLED',
    schemaFromParse(parseSetSyncEnabledPayload),
    async payload => handleSetSyncEnabled((payload as { enabled: boolean }).enabled)
  ),
  SET_MCP_READ_ONLY: entry(
    'SET_MCP_READ_ONLY',
    schemaFromParse(parseSetMcpReadOnlyPayload),
    async payload => handleSetMcpReadOnly((payload as { enabled: boolean }).enabled)
  ),
  RUN_INCREMENTAL_MEMORY_SYNC: entry(
    'RUN_INCREMENTAL_MEMORY_SYNC',
    schemaFromParse(parseRunIncrementalMemorySyncPayload),
    async payload =>
      handleIncrementalMemorySync(payload as Parameters<typeof handleIncrementalMemorySync>[0])
  ),
  ACK_PRIVACY_NOTICE: entry('ACK_PRIVACY_NOTICE', noPayloadSchema, async () =>
    handleAckPrivacyNotice()
  ),
  DELETE_CLOUD_MEMORY: entry('DELETE_CLOUD_MEMORY', noPayloadSchema, async () =>
    handleDeleteCloudMemory()
  ),
  DELETE_ACCOUNT: entry('DELETE_ACCOUNT', noPayloadSchema, async () => handleDeleteAccount()),
  EXPORT_LOCAL_MEMORY: entry('EXPORT_LOCAL_MEMORY', noPayloadSchema, async () =>
    handleExportLocalMemory()
  ),
  CLEAR_LOCAL_MEMORY: entry('CLEAR_LOCAL_MEMORY', noPayloadSchema, async () =>
    handleClearLocalMemory()
  ),
  CLEAR_LOCAL_RECALL_ADAPTATION: entry('CLEAR_LOCAL_RECALL_ADAPTATION', noPayloadSchema, async () =>
    handleClearLocalRecallAdaptation()
  ),
  LIST_USER_PREFERENCES: entry('LIST_USER_PREFERENCES', noPayloadSchema, async () =>
    handleListUserPreferences()
  ),
  CREATE_USER_PREFERENCE: entry(
    'CREATE_USER_PREFERENCE',
    schemaFromParse(parseCreateUserPreferencePayload),
    async payload =>
      handleCreateUserPreference(payload as Parameters<typeof handleCreateUserPreference>[0])
  ),
  UPDATE_USER_PREFERENCE: entry(
    'UPDATE_USER_PREFERENCE',
    schemaFromParse(parseUpdateUserPreferencePayload),
    async payload =>
      handleUpdateUserPreference(payload as Parameters<typeof handleUpdateUserPreference>[0])
  ),
  DELETE_USER_PREFERENCE: entry(
    'DELETE_USER_PREFERENCE',
    schemaFromParse(parseDeleteUserPreferencePayload),
    async payload =>
      handleDeleteUserPreference(payload as Parameters<typeof handleDeleteUserPreference>[0])
  ),
  LIST_PORTRAIT_UNDERSTANDING: entry('LIST_PORTRAIT_UNDERSTANDING', noPayloadSchema, async () =>
    handleListPortraitUnderstanding()
  ),
  DELETE_PORTRAIT_UNDERSTANDING: entry(
    'DELETE_PORTRAIT_UNDERSTANDING',
    schemaFromParse(parseDeletePortraitUnderstandingPayload),
    async payload =>
      handleDeletePortraitUnderstanding(
        payload as Parameters<typeof handleDeletePortraitUnderstanding>[0]
      )
  ),
  CLEAR_ALL_PORTRAIT_UNDERSTANDING: entry(
    'CLEAR_ALL_PORTRAIT_UNDERSTANDING',
    noPayloadSchema,
    async () => handleClearAllPortraitUnderstanding()
  ),
  PARSE_PREFERENCE_IMPORT: entry(
    'PARSE_PREFERENCE_IMPORT',
    schemaFromParse(parseParsePreferenceImportPayload),
    async payload =>
      handleParsePreferenceImport(payload as Parameters<typeof handleParsePreferenceImport>[0])
  ),
  OPTIMIZE_PREFERENCE_TEXT: entry(
    'OPTIMIZE_PREFERENCE_TEXT',
    schemaFromParse(parseOptimizePreferenceTextPayload),
    async payload =>
      handleOptimizePreferenceText(payload as Parameters<typeof handleOptimizePreferenceText>[0])
  ),
  EXPORT_PERSONALIZATION: entry(
    'EXPORT_PERSONALIZATION',
    schemaFromParse(parseExportPersonalizationPayload),
    async payload =>
      handleExportPersonalization(payload as Parameters<typeof handleExportPersonalization>[0])
  ),
  CAPTURE_TEXT_EXCERPT: entry(
    'CAPTURE_TEXT_EXCERPT',
    schemaFromParse(parseCaptureTextExcerptPayload),
    async payload =>
      handleCaptureTextExcerpt(payload as Parameters<typeof handleCaptureTextExcerpt>[0])
  ),
  CAPTURE_MANUAL_TEXT_EXCERPT: entry(
    'CAPTURE_MANUAL_TEXT_EXCERPT',
    schemaFromParse(parseCaptureManualTextExcerptPayload),
    async payload =>
      handleCaptureManualTextExcerpt(
        payload as Parameters<typeof handleCaptureManualTextExcerpt>[0]
      )
  ),
  RETRY_EXCERPT_MEDIA_REF: entry(
    'RETRY_EXCERPT_MEDIA_REF',
    schemaFromParse(parseRetryExcerptMediaRefPayload),
    async payload =>
      handleRetryExcerptMediaRef(payload as Parameters<typeof handleRetryExcerptMediaRef>[0])
  ),
  GET_EXCERPT_MEDIA_REPAIR_INVENTORY: entry(
    'GET_EXCERPT_MEDIA_REPAIR_INVENTORY',
    schemaFromParse(parseGetExcerptMediaRepairInventoryPayload),
    async payload =>
      handleGetExcerptMediaRepairInventory(
        payload as Parameters<typeof handleGetExcerptMediaRepairInventory>[0]
      )
  ),
  START_EXCERPT_MEDIA_REPAIR: entry('START_EXCERPT_MEDIA_REPAIR', noPayloadSchema, async () =>
    handleStartExcerptMediaRepair()
  ),
  GET_EXCERPT_MEDIA_REPAIR_PROGRESS: entry(
    'GET_EXCERPT_MEDIA_REPAIR_PROGRESS',
    noPayloadSchema,
    async () => handleGetExcerptMediaRepairProgress()
  ),
  CANCEL_EXCERPT_MEDIA_REPAIR: entry('CANCEL_EXCERPT_MEDIA_REPAIR', noPayloadSchema, async () =>
    handleCancelExcerptMediaRepair()
  ),
  GET_MEMORY_MEDIA_USAGE: entry('GET_MEMORY_MEDIA_USAGE', noPayloadSchema, async () =>
    handleGetMemoryMediaUsage()
  ),
  KICK_MEDIA_BYTE_DOWNLOAD: entry(
    'KICK_MEDIA_BYTE_DOWNLOAD',
    schemaFromParse(parseKickMediaByteDownloadPayload),
    async payload =>
      handleKickMediaByteDownload(payload as Parameters<typeof handleKickMediaByteDownload>[0])
  ),
  CLEAR_PAGE_PREVIEW_CACHE: entry('CLEAR_PAGE_PREVIEW_CACHE', noPayloadSchema, async () =>
    handleClearPagePreviewCache()
  ),
  LIST_MEMORY_ITEMS: entry(
    'LIST_MEMORY_ITEMS',
    schemaFromParse(parseListMemoryItemsPayload),
    async payload => handleListMemoryItems(payload as Parameters<typeof handleListMemoryItems>[0])
  ),
  LIST_VAULT_UNION_PAGE: entry(
    'LIST_VAULT_UNION_PAGE',
    schemaFromParse(parseListVaultUnionPagePayload),
    async payload =>
      handleListVaultUnionPage(payload as Parameters<typeof handleListVaultUnionPage>[0])
  ),
  LIST_SELECTABLE_EXCERPT_IDS: entry(
    'LIST_SELECTABLE_EXCERPT_IDS',
    schemaFromParse(parseListSelectableExcerptIdsPayload),
    async payload =>
      handleListSelectableExcerptIds(
        payload as Parameters<typeof handleListSelectableExcerptIds>[0]
      )
  ),
  LIST_AUTO_EXTRACT_INDEX: entry('LIST_AUTO_EXTRACT_INDEX', noPayloadSchema, async () =>
    handleListAutoExtractIndex()
  ),
  SEARCH_VAULT_ITEMS: entry(
    'SEARCH_VAULT_ITEMS',
    schemaFromParse(parseSearchVaultItemsPayload),
    async payload => handleSearchVaultItems(payload as Parameters<typeof handleSearchVaultItems>[0])
  ),
  GET_MEMORY_ITEM: entry(
    'GET_MEMORY_ITEM',
    schemaFromParse(parseGetMemoryItemPayload),
    async payload => handleGetMemoryItem(payload as Parameters<typeof handleGetMemoryItem>[0])
  ),
  DELETE_MEMORY_ITEM: entry(
    'DELETE_MEMORY_ITEM',
    schemaFromParse(parseDeleteMemoryItemPayload),
    async payload => handleDeleteMemoryItem(payload as Parameters<typeof handleDeleteMemoryItem>[0])
  ),
  DELETE_MEMORY_ITEMS_BATCH: entry(
    'DELETE_MEMORY_ITEMS_BATCH',
    schemaFromParse(parseDeleteMemoryItemsBatchPayload),
    async payload =>
      handleDeleteMemoryItemsBatch(payload as Parameters<typeof handleDeleteMemoryItemsBatch>[0])
  ),
  COUNT_VAULT_BATCH_SELECTION: entry(
    'COUNT_VAULT_BATCH_SELECTION',
    schemaFromParse(parseCountVaultBatchSelectionPayload),
    async payload =>
      handleCountVaultBatchSelection(
        payload as Parameters<typeof handleCountVaultBatchSelection>[0]
      )
  ),
  DELETE_VAULT_BATCH_SELECTION_CHUNK: entry(
    'DELETE_VAULT_BATCH_SELECTION_CHUNK',
    schemaFromParse(parseDeleteVaultBatchSelectionChunkPayload),
    async payload =>
      handleDeleteVaultBatchSelectionChunk(
        payload as Parameters<typeof handleDeleteVaultBatchSelectionChunk>[0]
      )
  ),
  BUMP_MEMORY_VAULT_REVISION: entry('BUMP_MEMORY_VAULT_REVISION', noPayloadSchema, async () =>
    handleBumpMemoryVaultRevision()
  ),
  UPDATE_MEMORY_NOTE: entry(
    'UPDATE_MEMORY_NOTE',
    schemaFromParse(parseUpdateMemoryNotePayload),
    async payload => handleUpdateMemoryNote(payload as Parameters<typeof handleUpdateMemoryNote>[0])
  ),
  UPDATE_MEMORY_TITLE: entry(
    'UPDATE_MEMORY_TITLE',
    schemaFromParse(parseUpdateMemoryTitlePayload),
    async payload =>
      handleUpdateMemoryTitle(payload as Parameters<typeof handleUpdateMemoryTitle>[0])
  ),
  COMPLETE_MANUAL_EXCERPT_TITLE: entry(
    'COMPLETE_MANUAL_EXCERPT_TITLE',
    schemaFromParse(parseCompleteManualExcerptTitlePayload),
    async payload =>
      handleCompleteManualExcerptTitle(
        payload as Parameters<typeof handleCompleteManualExcerptTitle>[0]
      )
  ),
  LIST_NOTE_ENTRIES: entry(
    'LIST_NOTE_ENTRIES',
    schemaFromParse(parseListNoteEntriesPayload),
    async payload => handleListNoteEntries(payload as Parameters<typeof handleListNoteEntries>[0])
  ),
  ADD_NOTE_ENTRY: entry(
    'ADD_NOTE_ENTRY',
    schemaFromParse(parseAddNoteEntryPayload),
    async payload => handleAddNoteEntry(payload as Parameters<typeof handleAddNoteEntry>[0])
  ),
  UPDATE_NOTE_ENTRY: entry(
    'UPDATE_NOTE_ENTRY',
    schemaFromParse(parseUpdateNoteEntryPayload),
    async payload => handleUpdateNoteEntry(payload as Parameters<typeof handleUpdateNoteEntry>[0])
  ),
  DELETE_NOTE_ENTRY: entry(
    'DELETE_NOTE_ENTRY',
    schemaFromParse(parseDeleteNoteEntryPayload),
    async payload => handleDeleteNoteEntry(payload as Parameters<typeof handleDeleteNoteEntry>[0])
  ),
  RECORD_MEMORY_OPEN: entry(
    'RECORD_MEMORY_OPEN',
    schemaFromParse(parseRecordMemoryOpenPayload),
    async payload => handleRecordMemoryOpen(payload as Parameters<typeof handleRecordMemoryOpen>[0])
  ),
  RECORD_RECALL_DISMISS: entry(
    'RECORD_RECALL_DISMISS',
    schemaFromParse(parseRecordRecallDismissPayload),
    async payload =>
      handleRecordRecallDismiss(payload as Parameters<typeof handleRecordRecallDismiss>[0])
  ),
  RECORD_RECALL_SETTLE: entry(
    'RECORD_RECALL_SETTLE',
    schemaFromParse(parseRecordRecallSettlePayload),
    async payload =>
      handleRecordRecallSettle(payload as Parameters<typeof handleRecordRecallSettle>[0])
  ),
  EXPORT_DETAIL_EXPORT: entry(
    'EXPORT_DETAIL_EXPORT',
    schemaFromParse(parseExportDetailExportPayload),
    async payload =>
      handleExportDetailExport(payload as Parameters<typeof handleExportDetailExport>[0])
  ),
  GET_PAGE_PREVIEW: entry(
    'GET_PAGE_PREVIEW',
    schemaFromParse(parseGetPagePreviewPayload),
    async payload => handleGetPagePreview(payload as Parameters<typeof handleGetPagePreview>[0])
  ),
  GET_REGION_PREVIEW: entry(
    'GET_REGION_PREVIEW',
    schemaFromParse(parseGetRegionPreviewPayload),
    async payload => handleGetRegionPreview(payload as Parameters<typeof handleGetRegionPreview>[0])
  ),
  CAPTURE_REGION_PREVIEW: entry(
    'CAPTURE_REGION_PREVIEW',
    schemaFromParse(parseCaptureRegionPreviewPayload),
    async payload =>
      handleCaptureRegionPreview(payload as Parameters<typeof handleCaptureRegionPreview>[0])
  ),
  RESOLVE_CAPTURE_ECHO: entry(
    'RESOLVE_CAPTURE_ECHO',
    schemaFromParse(parseResolveCaptureEchoPayload),
    async payload =>
      handleResolveCaptureEcho(payload as Parameters<typeof handleResolveCaptureEcho>[0])
  ),
  CAPTURE_ECHO_SHOWN: entry(
    'CAPTURE_ECHO_SHOWN',
    schemaFromParse(parseCaptureEchoShownPayload),
    async payload => handleCaptureEchoShown(payload as Parameters<typeof handleCaptureEchoShown>[0])
  ),
  CAPTURE_ECHO_OPEN_CLICKED: entry(
    'CAPTURE_ECHO_OPEN_CLICKED',
    schemaFromParse(parseCaptureEchoOpenClickedPayload),
    async payload =>
      handleCaptureEchoOpenClicked(payload as Parameters<typeof handleCaptureEchoOpenClicked>[0])
  ),
  SELECTION_FIND_CLICKED: entry(
    'SELECTION_FIND_CLICKED',
    schemaFromParse(parseSelectionFindClickedPayload),
    async payload =>
      handleSelectionFindClicked(payload as Parameters<typeof handleSelectionFindClicked>[0])
  ),
  RECALL_WITH_CLUE: entry(
    'RECALL_WITH_CLUE',
    schemaFromParse(parseRecallWithCluePayload),
    async payload => handleRecallWithClue(payload as Parameters<typeof handleRecallWithClue>[0])
  ),
  PORTRAIT_PROMOTE_ON_CONFIRM: entry(
    'PORTRAIT_PROMOTE_ON_CONFIRM',
    schemaFromParse(parsePortraitPromotePayload),
    async payload =>
      handlePortraitPromoteOnConfirm(
        payload as Parameters<typeof handlePortraitPromoteOnConfirm>[0]
      )
  ),
  PORTRAIT_REFUTE_ON_DISMISS: entry(
    'PORTRAIT_REFUTE_ON_DISMISS',
    schemaFromParse(parsePortraitRefutePayload),
    async payload =>
      handlePortraitRefuteOnDismiss(payload as Parameters<typeof handlePortraitRefuteOnDismiss>[0])
  ),
  PORTRAIT_APPROVE_FACT: entry(
    'PORTRAIT_APPROVE_FACT',
    schemaFromParse(parsePortraitFactIdPayload),
    async payload =>
      handlePortraitApproveFact(payload as Parameters<typeof handlePortraitApproveFact>[0])
  ),
  PORTRAIT_DECLINE_FACT: entry(
    'PORTRAIT_DECLINE_FACT',
    schemaFromParse(parsePortraitFactIdPayload),
    async payload =>
      handlePortraitDeclineFact(payload as Parameters<typeof handlePortraitDeclineFact>[0])
  ),
  GET_PORTRAIT_SUMMARY: entry('GET_PORTRAIT_SUMMARY', noPayloadSchema, async () =>
    handleGetPortraitSummary()
  ),
  GENERATE_PORTRAIT_CLUSTERS: entry(
    'GENERATE_PORTRAIT_CLUSTERS',
    schemaFromParse(parseGeneratePortraitClustersPayload),
    async payload =>
      handleGeneratePortraitClusters(
        payload as Parameters<typeof handleGeneratePortraitClusters>[0]
      )
  ),
  GENERATE_PORTRAIT_NARRATIVE: entry(
    'GENERATE_PORTRAIT_NARRATIVE',
    schemaFromParse(parseGeneratePortraitNarrativePayload),
    async payload =>
      handleGeneratePortraitNarrative(
        payload as Parameters<typeof handleGeneratePortraitNarrative>[0]
      )
  ),
  RECALL_CANCEL: entry('RECALL_CANCEL', schemaFromParse(parseRecallCancelPayload), async payload =>
    handleRecallCancel(payload as Parameters<typeof handleRecallCancel>[0])
  ),
  GET_RECALL_PAGE_CONTEXT: entry('GET_RECALL_PAGE_CONTEXT', noPayloadSchema, async () =>
    handleGetRecallPageContext()
  ),
  RESOLVE_CLUE_URL_DISPLAY: entry(
    'RESOLVE_CLUE_URL_DISPLAY',
    schemaFromParse(parseResolveClueUrlDisplayPayload),
    async payload =>
      handleResolveClueUrlDisplay(payload as Parameters<typeof handleResolveClueUrlDisplay>[0])
  ),
  MCP_RECALL_EVIDENCE: entry(
    'MCP_RECALL_EVIDENCE',
    schemaFromParse(parseMcpRecallEvidencePayload),
    async payload =>
      handleMcpRecallEvidence(payload as Parameters<typeof handleMcpRecallEvidence>[0])
  ),
  GET_CHROME_BOOKMARK_IMPORT_STATUS: entry(
    'GET_CHROME_BOOKMARK_IMPORT_STATUS',
    noPayloadSchema,
    async () => handleGetChromeBookmarkImportStatus()
  ),
  ENSURE_CHROME_BOOKMARKS_IMPORTED: entry(
    'ENSURE_CHROME_BOOKMARKS_IMPORTED',
    noPayloadSchema,
    async () => handleEnsureChromeBookmarksImported()
  ),
  GET_BEHAVIOR_HISTORY_IMPORT_STATUS: entry(
    'GET_BEHAVIOR_HISTORY_IMPORT_STATUS',
    noPayloadSchema,
    async () => handleGetBehaviorHistoryImportStatus()
  ),
  IMPORT_BEHAVIOR_HISTORY: entry('IMPORT_BEHAVIOR_HISTORY', noPayloadSchema, async () =>
    handleImportBehaviorHistory()
  ),
  CLEAR_BEHAVIOR_HISTORY: entry('CLEAR_BEHAVIOR_HISTORY', noPayloadSchema, async () =>
    handleClearBehaviorHistory()
  ),
  GET_COLD_START_STATUS: entry('GET_COLD_START_STATUS', noPayloadSchema, async () =>
    handleGetColdStartStatus()
  ),
  GENERATE_GETTING_STARTED_CLUE_SAMPLES: entry(
    'GENERATE_GETTING_STARTED_CLUE_SAMPLES',
    schemaFromParse(parseGenerateGettingStartedClueSamplesPayload),
    async payload =>
      handleGenerateGettingStartedClueSamples(
        payload as Parameters<typeof handleGenerateGettingStartedClueSamples>[0]
      )
  ),
  IMPORT_LOCAL_MEMORY: entry(
    'IMPORT_LOCAL_MEMORY',
    schemaFromParse(parseImportLocalMemoryPayload),
    async payload =>
      handleImportLocalMemory(payload as Parameters<typeof handleImportLocalMemory>[0])
  ),
  GET_BOOKMARK_SYNC_STALENESS: entry('GET_BOOKMARK_SYNC_STALENESS', noPayloadSchema, async () =>
    handleGetBookmarkSyncStaleness()
  ),
  GET_BOOKMARK_VAULT_TREE: entry(
    'GET_BOOKMARK_VAULT_TREE',
    schemaFromParse(parseGetBookmarkVaultTreePayload),
    async payload =>
      handleGetBookmarkVaultTree(payload as Parameters<typeof handleGetBookmarkVaultTree>[0])
  ),
  GET_EXTENSION_COMMANDS: entry('GET_EXTENSION_COMMANDS', noPayloadSchema, async () =>
    handleGetExtensionCommands()
  ),
  OPEN_CHROME_SHORTCUTS_PAGE: entry('OPEN_CHROME_SHORTCUTS_PAGE', noPayloadSchema, async () =>
    handleOpenChromeShortcutsPage()
  ),
  OPEN_RECALL_SHELL: entry(
    'OPEN_RECALL_SHELL',
    schemaFromParse(parseOpenRecallShellPayload),
    async (payload, ctx) =>
      handleOpenRecallShell(
        {
          ...(typeof ctx.sender?.tab?.id === 'number' ? { tabId: ctx.sender.tab.id } : {}),
          ...(typeof ctx.sender?.tab?.windowId === 'number'
            ? { windowId: ctx.sender.tab.windowId }
            : {})
        },
        payload as Parameters<typeof handleOpenRecallShell>[1]
      ),
    true
  ),
  NAVIGATE_ACTIVE_TAB: entry(
    'NAVIGATE_ACTIVE_TAB',
    schemaFromParse(parseNavigateActiveTabPayload),
    async payload =>
      handleNavigateActiveTab(payload as Parameters<typeof handleNavigateActiveTab>[0])
  ),
  OPEN_SOURCE_AND_LOCATE_EXCERPT: entry(
    'OPEN_SOURCE_AND_LOCATE_EXCERPT',
    schemaFromParse(parseOpenSourceAndLocateExcerptPayload),
    async payload =>
      handleOpenSourceAndLocateExcerpt(
        payload as Parameters<typeof handleOpenSourceAndLocateExcerpt>[0]
      )
  ),
  GET_USER_SETTINGS: entry('GET_USER_SETTINGS', noPayloadSchema, async () =>
    handleGetUserSettings()
  ),
  UPDATE_USER_SETTINGS: entry(
    'UPDATE_USER_SETTINGS',
    schemaFromParse(parseUpdateUserSettingsPayload),
    async payload =>
      handleUpdateUserSettings(payload as Parameters<typeof handleUpdateUserSettings>[0])
  ),
  GET_AI_HOSTED_QUOTA: entry(
    'GET_AI_HOSTED_QUOTA',
    schemaFromParse(parseGetAiHostedQuotaPayload),
    async payload => handleGetAiHostedQuota(payload as Parameters<typeof handleGetAiHostedQuota>[0])
  ),
  GET_DUAL_THREAD_LEARNING_STATUS: entry(
    'GET_DUAL_THREAD_LEARNING_STATUS',
    noPayloadSchema,
    async () => handleGetDualThreadLearningStatus()
  ),
  DELETE_DUAL_THREAD_CONTRIBUTED_SKETCHES: entry(
    'DELETE_DUAL_THREAD_CONTRIBUTED_SKETCHES',
    noPayloadSchema,
    async () => handleDeleteDualThreadContributedSketches()
  ),
  MAYBE_UPLOAD_DUAL_THREAD_SKETCH: entry(
    'MAYBE_UPLOAD_DUAL_THREAD_SKETCH',
    noPayloadSchema,
    async () => handleMaybeUploadDualThreadSketch()
  ),
  GET_DAILY_REVIEW: entry('GET_DAILY_REVIEW', noPayloadSchema, async () => handleGetDailyReview()),
  ...(import.meta.env.DEV
    ? {
        DEV_SEED_RECALL_PROBE: entry(
          'DEV_SEED_RECALL_PROBE',
          schemaFromParse(parseSeedRecallProbePayload),
          async payload => {
            if (!import.meta.env.DEV) {
              return {
                ok: false as const,
                errorCode: 'DEV_ONLY' as const,
                error: 'DEV_SEED_RECALL_PROBE 仅开发构建可用'
              }
            }
            return handleDebugBackgroundMessage(
              (payload === undefined
                ? { scope: BACKGROUND_MESSAGE_SCOPE, type: 'DEV_SEED_RECALL_PROBE' as const }
                : {
                    scope: BACKGROUND_MESSAGE_SCOPE,
                    type: 'DEV_SEED_RECALL_PROBE' as const,
                    payload
                  }) as DebugBackgroundMessage
            )
          }
        ),
        DEV_PURGE_PROBE_NOISE: entry('DEV_PURGE_PROBE_NOISE', noPayloadSchema, async payload => {
          if (!import.meta.env.DEV) {
            return {
              ok: false as const,
              errorCode: 'DEV_ONLY' as const,
              error: 'DEV_PURGE_PROBE_NOISE 仅开发构建可用'
            }
          }
          return handleDebugBackgroundMessage(
            (payload === undefined
              ? { scope: BACKGROUND_MESSAGE_SCOPE, type: 'DEV_PURGE_PROBE_NOISE' as const }
              : {
                  scope: BACKGROUND_MESSAGE_SCOPE,
                  type: 'DEV_PURGE_PROBE_NOISE' as const,
                  payload
                }) as DebugBackgroundMessage
          )
        }),
        DEV_PROBE_CLEANUP: entry(
          'DEV_PROBE_CLEANUP',
          schemaFromParse(parseProbeCleanupPayload),
          async payload => {
            if (!import.meta.env.DEV) {
              return {
                ok: false as const,
                errorCode: 'DEV_ONLY' as const,
                error: 'DEV_PROBE_CLEANUP 仅开发构建可用'
              }
            }
            return handleDebugBackgroundMessage(
              (payload === undefined
                ? { scope: BACKGROUND_MESSAGE_SCOPE, type: 'DEV_PROBE_CLEANUP' as const }
                : {
                    scope: BACKGROUND_MESSAGE_SCOPE,
                    type: 'DEV_PROBE_CLEANUP' as const,
                    payload
                  }) as DebugBackgroundMessage
            )
          }
        ),
        DEV_BACKDATE_MEMORY_SAVED_AT: entry(
          'DEV_BACKDATE_MEMORY_SAVED_AT',
          schemaFromParse(parseBackdateMemorySavedAtPayload),
          async payload => {
            if (!import.meta.env.DEV) {
              return {
                ok: false as const,
                errorCode: 'DEV_ONLY' as const,
                error: 'DEV_BACKDATE_MEMORY_SAVED_AT 仅开发构建可用'
              }
            }
            return handleDebugBackgroundMessage(
              (payload === undefined
                ? { scope: BACKGROUND_MESSAGE_SCOPE, type: 'DEV_BACKDATE_MEMORY_SAVED_AT' as const }
                : {
                    scope: BACKGROUND_MESSAGE_SCOPE,
                    type: 'DEV_BACKDATE_MEMORY_SAVED_AT' as const,
                    payload
                  }) as DebugBackgroundMessage
            )
          }
        ),
        DEV_PROBE_VAULT_SNAPSHOT: entry(
          'DEV_PROBE_VAULT_SNAPSHOT',
          noPayloadSchema,
          async payload => {
            if (!import.meta.env.DEV) {
              return {
                ok: false as const,
                errorCode: 'DEV_ONLY' as const,
                error: 'DEV_PROBE_VAULT_SNAPSHOT 仅开发构建可用'
              }
            }
            return handleDebugBackgroundMessage(
              (payload === undefined
                ? { scope: BACKGROUND_MESSAGE_SCOPE, type: 'DEV_PROBE_VAULT_SNAPSHOT' as const }
                : {
                    scope: BACKGROUND_MESSAGE_SCOPE,
                    type: 'DEV_PROBE_VAULT_SNAPSHOT' as const,
                    payload
                  }) as DebugBackgroundMessage
            )
          }
        ),
        DEV_PROBE_INSPECT_MEMORY: entry(
          'DEV_PROBE_INSPECT_MEMORY',
          schemaFromParse(parseInspectMemoryPayload),
          async payload => {
            if (!import.meta.env.DEV) {
              return {
                ok: false as const,
                errorCode: 'DEV_ONLY' as const,
                error: 'DEV_PROBE_INSPECT_MEMORY 仅开发构建可用'
              }
            }
            return handleDebugBackgroundMessage(
              (payload === undefined
                ? { scope: BACKGROUND_MESSAGE_SCOPE, type: 'DEV_PROBE_INSPECT_MEMORY' as const }
                : {
                    scope: BACKGROUND_MESSAGE_SCOPE,
                    type: 'DEV_PROBE_INSPECT_MEMORY' as const,
                    payload
                  }) as DebugBackgroundMessage
            )
          }
        ),
        DEV_LIST_PROBE_FIXTURES: entry(
          'DEV_LIST_PROBE_FIXTURES',
          schemaFromParse(parseListProbeFixturesPayload),
          async payload => {
            if (!import.meta.env.DEV) {
              return {
                ok: false as const,
                errorCode: 'DEV_ONLY' as const,
                error: 'DEV_LIST_PROBE_FIXTURES 仅开发构建可用'
              }
            }
            return handleDebugBackgroundMessage(
              (payload === undefined
                ? { scope: BACKGROUND_MESSAGE_SCOPE, type: 'DEV_LIST_PROBE_FIXTURES' as const }
                : {
                    scope: BACKGROUND_MESSAGE_SCOPE,
                    type: 'DEV_LIST_PROBE_FIXTURES' as const,
                    payload
                  }) as DebugBackgroundMessage
            )
          }
        ),
        DEV_COLD_MEMORY_IMPACT: entry('DEV_COLD_MEMORY_IMPACT', noPayloadSchema, async payload => {
          if (!import.meta.env.DEV) {
            return {
              ok: false as const,
              errorCode: 'DEV_ONLY' as const,
              error: 'DEV_COLD_MEMORY_IMPACT 仅开发构建可用'
            }
          }
          return handleDebugBackgroundMessage(
            (payload === undefined
              ? { scope: BACKGROUND_MESSAGE_SCOPE, type: 'DEV_COLD_MEMORY_IMPACT' as const }
              : {
                  scope: BACKGROUND_MESSAGE_SCOPE,
                  type: 'DEV_COLD_MEMORY_IMPACT' as const,
                  payload
                }) as DebugBackgroundMessage
          )
        }),
        DEV_COLD_MEMORY_LATENCY: entry(
          'DEV_COLD_MEMORY_LATENCY',
          schemaFromParse(parseColdMemoryLatencyPayload),
          async payload => {
            if (!import.meta.env.DEV) {
              return {
                ok: false as const,
                errorCode: 'DEV_ONLY' as const,
                error: 'DEV_COLD_MEMORY_LATENCY 仅开发构建可用'
              }
            }
            return handleDebugBackgroundMessage(
              (payload === undefined
                ? { scope: BACKGROUND_MESSAGE_SCOPE, type: 'DEV_COLD_MEMORY_LATENCY' as const }
                : {
                    scope: BACKGROUND_MESSAGE_SCOPE,
                    type: 'DEV_COLD_MEMORY_LATENCY' as const,
                    payload
                  }) as DebugBackgroundMessage
            )
          }
        ),
        DEV_RUN_PROBE_BATCH: entry(
          'DEV_RUN_PROBE_BATCH',
          schemaFromParse(parseRunProbeBatchPayload),
          async payload => {
            if (!import.meta.env.DEV) {
              return {
                ok: false as const,
                errorCode: 'DEV_ONLY' as const,
                error: 'DEV_RUN_PROBE_BATCH 仅开发构建可用'
              }
            }
            return handleDebugBackgroundMessage(
              (payload === undefined
                ? { scope: BACKGROUND_MESSAGE_SCOPE, type: 'DEV_RUN_PROBE_BATCH' as const }
                : {
                    scope: BACKGROUND_MESSAGE_SCOPE,
                    type: 'DEV_RUN_PROBE_BATCH' as const,
                    payload
                  }) as DebugBackgroundMessage
            )
          }
        ),
        DEV_GET_PROBE_BATCH_PROGRESS: entry(
          'DEV_GET_PROBE_BATCH_PROGRESS',
          noPayloadSchema,
          async payload => {
            if (!import.meta.env.DEV) {
              return {
                ok: false as const,
                errorCode: 'DEV_ONLY' as const,
                error: 'DEV_GET_PROBE_BATCH_PROGRESS 仅开发构建可用'
              }
            }
            return handleDebugBackgroundMessage(
              (payload === undefined
                ? { scope: BACKGROUND_MESSAGE_SCOPE, type: 'DEV_GET_PROBE_BATCH_PROGRESS' as const }
                : {
                    scope: BACKGROUND_MESSAGE_SCOPE,
                    type: 'DEV_GET_PROBE_BATCH_PROGRESS' as const,
                    payload
                  }) as DebugBackgroundMessage
            )
          }
        ),
        DEV_LIST_PROBE_RUNS: entry('DEV_LIST_PROBE_RUNS', noPayloadSchema, async payload => {
          if (!import.meta.env.DEV) {
            return {
              ok: false as const,
              errorCode: 'DEV_ONLY' as const,
              error: 'DEV_LIST_PROBE_RUNS 仅开发构建可用'
            }
          }
          return handleDebugBackgroundMessage(
            (payload === undefined
              ? { scope: BACKGROUND_MESSAGE_SCOPE, type: 'DEV_LIST_PROBE_RUNS' as const }
              : {
                  scope: BACKGROUND_MESSAGE_SCOPE,
                  type: 'DEV_LIST_PROBE_RUNS' as const,
                  payload
                }) as DebugBackgroundMessage
          )
        }),
        DEV_EXPORT_PROBE_RUN_HISTORY: entry(
          'DEV_EXPORT_PROBE_RUN_HISTORY',
          noPayloadSchema,
          async payload => {
            if (!import.meta.env.DEV) {
              return {
                ok: false as const,
                errorCode: 'DEV_ONLY' as const,
                error: 'DEV_EXPORT_PROBE_RUN_HISTORY 仅开发构建可用'
              }
            }
            return handleDebugBackgroundMessage(
              (payload === undefined
                ? { scope: BACKGROUND_MESSAGE_SCOPE, type: 'DEV_EXPORT_PROBE_RUN_HISTORY' as const }
                : {
                    scope: BACKGROUND_MESSAGE_SCOPE,
                    type: 'DEV_EXPORT_PROBE_RUN_HISTORY' as const,
                    payload
                  }) as DebugBackgroundMessage
            )
          }
        ),
        DEV_GET_PROBE_RUN: entry(
          'DEV_GET_PROBE_RUN',
          schemaFromParse(parseGetProbeRunPayload),
          async payload => {
            if (!import.meta.env.DEV) {
              return {
                ok: false as const,
                errorCode: 'DEV_ONLY' as const,
                error: 'DEV_GET_PROBE_RUN 仅开发构建可用'
              }
            }
            return handleDebugBackgroundMessage(
              (payload === undefined
                ? { scope: BACKGROUND_MESSAGE_SCOPE, type: 'DEV_GET_PROBE_RUN' as const }
                : {
                    scope: BACKGROUND_MESSAGE_SCOPE,
                    type: 'DEV_GET_PROBE_RUN' as const,
                    payload
                  }) as DebugBackgroundMessage
            )
          }
        ),
        DEV_DIFF_PROBE_RUNS: entry(
          'DEV_DIFF_PROBE_RUNS',
          schemaFromParse(parseDiffProbeRunsPayload),
          async payload => {
            if (!import.meta.env.DEV) {
              return {
                ok: false as const,
                errorCode: 'DEV_ONLY' as const,
                error: 'DEV_DIFF_PROBE_RUNS 仅开发构建可用'
              }
            }
            return handleDebugBackgroundMessage(
              (payload === undefined
                ? { scope: BACKGROUND_MESSAGE_SCOPE, type: 'DEV_DIFF_PROBE_RUNS' as const }
                : {
                    scope: BACKGROUND_MESSAGE_SCOPE,
                    type: 'DEV_DIFF_PROBE_RUNS' as const,
                    payload
                  }) as DebugBackgroundMessage
            )
          }
        ),
        DEV_PROBE_SEED_ASSERT: entry('DEV_PROBE_SEED_ASSERT', noPayloadSchema, async payload => {
          if (!import.meta.env.DEV) {
            return {
              ok: false as const,
              errorCode: 'DEV_ONLY' as const,
              error: 'DEV_PROBE_SEED_ASSERT 仅开发构建可用'
            }
          }
          return handleDebugBackgroundMessage(
            (payload === undefined
              ? { scope: BACKGROUND_MESSAGE_SCOPE, type: 'DEV_PROBE_SEED_ASSERT' as const }
              : {
                  scope: BACKGROUND_MESSAGE_SCOPE,
                  type: 'DEV_PROBE_SEED_ASSERT' as const,
                  payload
                }) as DebugBackgroundMessage
          )
        }),
        DEV_PROBE_USERSIM_IMPORT: entry(
          'DEV_PROBE_USERSIM_IMPORT',
          schemaFromParse(parseProbeUsersimImportPayload),
          async payload => {
            if (!import.meta.env.DEV) {
              return {
                ok: false as const,
                errorCode: 'DEV_ONLY' as const,
                error: 'DEV_PROBE_USERSIM_IMPORT 仅开发构建可用'
              }
            }
            return handleDebugBackgroundMessage(
              (payload === undefined
                ? { scope: BACKGROUND_MESSAGE_SCOPE, type: 'DEV_PROBE_USERSIM_IMPORT' as const }
                : {
                    scope: BACKGROUND_MESSAGE_SCOPE,
                    type: 'DEV_PROBE_USERSIM_IMPORT' as const,
                    payload
                  }) as DebugBackgroundMessage
            )
          }
        ),
        DEV_PROBE_SAMPLE: entry(
          'DEV_PROBE_SAMPLE',
          schemaFromParse(parseProbeSamplePayload),
          async payload => {
            if (!import.meta.env.DEV) {
              return {
                ok: false as const,
                errorCode: 'DEV_ONLY' as const,
                error: 'DEV_PROBE_SAMPLE 仅开发构建可用'
              }
            }
            return handleDebugBackgroundMessage(
              (payload === undefined
                ? { scope: BACKGROUND_MESSAGE_SCOPE, type: 'DEV_PROBE_SAMPLE' as const }
                : {
                    scope: BACKGROUND_MESSAGE_SCOPE,
                    type: 'DEV_PROBE_SAMPLE' as const,
                    payload
                  }) as DebugBackgroundMessage
            )
          }
        ),
        DEV_PROBE_SET_WRITE_TOKEN: entry(
          'DEV_PROBE_SET_WRITE_TOKEN',
          schemaFromParse(parseProbeSetWriteTokenPayload),
          async payload => {
            if (!import.meta.env.DEV) {
              return {
                ok: false as const,
                errorCode: 'DEV_ONLY' as const,
                error: 'DEV_PROBE_SET_WRITE_TOKEN 仅开发构建可用'
              }
            }
            return handleDebugBackgroundMessage(
              (payload === undefined
                ? { scope: BACKGROUND_MESSAGE_SCOPE, type: 'DEV_PROBE_SET_WRITE_TOKEN' as const }
                : {
                    scope: BACKGROUND_MESSAGE_SCOPE,
                    type: 'DEV_PROBE_SET_WRITE_TOKEN' as const,
                    payload
                  }) as DebugBackgroundMessage
            )
          }
        ),
        DEV_PROBE_CLEAR_WRITE_TOKEN: entry(
          'DEV_PROBE_CLEAR_WRITE_TOKEN',
          noPayloadSchema,
          async payload => {
            if (!import.meta.env.DEV) {
              return {
                ok: false as const,
                errorCode: 'DEV_ONLY' as const,
                error: 'DEV_PROBE_CLEAR_WRITE_TOKEN 仅开发构建可用'
              }
            }
            return handleDebugBackgroundMessage(
              (payload === undefined
                ? { scope: BACKGROUND_MESSAGE_SCOPE, type: 'DEV_PROBE_CLEAR_WRITE_TOKEN' as const }
                : {
                    scope: BACKGROUND_MESSAGE_SCOPE,
                    type: 'DEV_PROBE_CLEAR_WRITE_TOKEN' as const,
                    payload
                  }) as DebugBackgroundMessage
            )
          }
        ),
        DEV_PROBE_HAS_WRITE_TOKEN: entry(
          'DEV_PROBE_HAS_WRITE_TOKEN',
          noPayloadSchema,
          async payload => {
            if (!import.meta.env.DEV) {
              return {
                ok: false as const,
                errorCode: 'DEV_ONLY' as const,
                error: 'DEV_PROBE_HAS_WRITE_TOKEN 仅开发构建可用'
              }
            }
            return handleDebugBackgroundMessage(
              (payload === undefined
                ? { scope: BACKGROUND_MESSAGE_SCOPE, type: 'DEV_PROBE_HAS_WRITE_TOKEN' as const }
                : {
                    scope: BACKGROUND_MESSAGE_SCOPE,
                    type: 'DEV_PROBE_HAS_WRITE_TOKEN' as const,
                    payload
                  }) as DebugBackgroundMessage
            )
          }
        ),
        DEV_PROBE_TRIGGER_SYNTHETIC: entry(
          'DEV_PROBE_TRIGGER_SYNTHETIC',
          noPayloadSchema,
          async payload => {
            if (!import.meta.env.DEV) {
              return {
                ok: false as const,
                errorCode: 'DEV_ONLY' as const,
                error: 'DEV_PROBE_TRIGGER_SYNTHETIC 仅开发构建可用'
              }
            }
            return handleDebugBackgroundMessage(
              (payload === undefined
                ? { scope: BACKGROUND_MESSAGE_SCOPE, type: 'DEV_PROBE_TRIGGER_SYNTHETIC' as const }
                : {
                    scope: BACKGROUND_MESSAGE_SCOPE,
                    type: 'DEV_PROBE_TRIGGER_SYNTHETIC' as const,
                    payload
                  }) as DebugBackgroundMessage
            )
          }
        ),
        DEV_PROBE_GET_FLUSH_STATUS: entry(
          'DEV_PROBE_GET_FLUSH_STATUS',
          noPayloadSchema,
          async payload => {
            if (!import.meta.env.DEV) {
              return {
                ok: false as const,
                errorCode: 'DEV_ONLY' as const,
                error: 'DEV_PROBE_GET_FLUSH_STATUS 仅开发构建可用'
              }
            }
            return handleDebugBackgroundMessage(
              (payload === undefined
                ? { scope: BACKGROUND_MESSAGE_SCOPE, type: 'DEV_PROBE_GET_FLUSH_STATUS' as const }
                : {
                    scope: BACKGROUND_MESSAGE_SCOPE,
                    type: 'DEV_PROBE_GET_FLUSH_STATUS' as const,
                    payload
                  }) as DebugBackgroundMessage
            )
          }
        ),
        DEV_PROBE_GET_ENRICHMENT_BACKFILL_STATUS: entry(
          'DEV_PROBE_GET_ENRICHMENT_BACKFILL_STATUS',
          noPayloadSchema,
          async payload => {
            if (!import.meta.env.DEV) {
              return {
                ok: false as const,
                errorCode: 'DEV_ONLY' as const,
                error: 'DEV_PROBE_GET_ENRICHMENT_BACKFILL_STATUS 仅开发构建可用'
              }
            }
            return handleDebugBackgroundMessage(
              (payload === undefined
                ? {
                    scope: BACKGROUND_MESSAGE_SCOPE,
                    type: 'DEV_PROBE_GET_ENRICHMENT_BACKFILL_STATUS' as const
                  }
                : {
                    scope: BACKGROUND_MESSAGE_SCOPE,
                    type: 'DEV_PROBE_GET_ENRICHMENT_BACKFILL_STATUS' as const,
                    payload
                  }) as DebugBackgroundMessage
            )
          }
        ),
        DEV_PROBE_RESET_BASELINE: entry(
          'DEV_PROBE_RESET_BASELINE',
          noPayloadSchema,
          async payload => {
            if (!import.meta.env.DEV) {
              return {
                ok: false as const,
                errorCode: 'DEV_ONLY' as const,
                error: 'DEV_PROBE_RESET_BASELINE 仅开发构建可用'
              }
            }
            return handleDebugBackgroundMessage(
              (payload === undefined
                ? { scope: BACKGROUND_MESSAGE_SCOPE, type: 'DEV_PROBE_RESET_BASELINE' as const }
                : {
                    scope: BACKGROUND_MESSAGE_SCOPE,
                    type: 'DEV_PROBE_RESET_BASELINE' as const,
                    payload
                  }) as DebugBackgroundMessage
            )
          }
        ),
        DEV_PROBE_UNDERSTAND_DECOMPOSE: entry(
          'DEV_PROBE_UNDERSTAND_DECOMPOSE',
          schemaFromParse(parseUnderstandDecomposePayload),
          async payload => {
            if (!import.meta.env.DEV) {
              return {
                ok: false as const,
                errorCode: 'DEV_ONLY' as const,
                error: 'DEV_PROBE_UNDERSTAND_DECOMPOSE 仅开发构建可用'
              }
            }
            return handleDebugBackgroundMessage(
              (payload === undefined
                ? {
                    scope: BACKGROUND_MESSAGE_SCOPE,
                    type: 'DEV_PROBE_UNDERSTAND_DECOMPOSE' as const
                  }
                : {
                    scope: BACKGROUND_MESSAGE_SCOPE,
                    type: 'DEV_PROBE_UNDERSTAND_DECOMPOSE' as const,
                    payload
                  }) as DebugBackgroundMessage
            )
          }
        )
      }
    : {})
}

/** 注册表型名有序列表。 */
export const MESSAGE_MAP_TYPES: string[] = Object.keys(MESSAGE_MAP).sort()

/** 按 type 查注册行。 */
export function getMessageMapEntry(type: string): MessageMapEntry | undefined {
  return MESSAGE_MAP[type]
}

/** 有 payload Zod 的型（非 noPayloadSchema）。 */
export function messageMapPayloadSchemaTypes(): string[] {
  return MESSAGE_MAP_TYPES.filter(t => MESSAGE_MAP[t]?.requestSchema !== noPayloadSchema)
}
