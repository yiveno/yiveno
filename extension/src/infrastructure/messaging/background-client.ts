import type {
  BackgroundMessage,
  BackgroundMessageResponse,
  BackgroundMessageType
} from '@/core/messaging/background-messages'
import { BACKGROUND_MESSAGE_SCOPE } from '@/core/messaging/constants'
import type {
  AuthSignInResponse,
  AuthSignOutMode,
  AuthSignOutResponse,
  ClearLocalMemoryResponse,
  ClearLocalRecallAdaptationResponse,
  DeleteAccountResponse,
  DeleteCloudMemoryResponse,
  GetAuthStateResponse,
  GetLoginMigrationStatusResponse,
  LoginMigrationAction,
  ResolveLoginMigrationResponse,
  GetSubscriptionStatusResponse,
  GetSyncStatusResponse,
  ListAccountDevicesResponse,
  RenameAccountDeviceResponse,
  RevokeAccountDeviceResponse,
  GetPreferredNameResponse,
  UpdatePreferredNameResponse,
  CreateBillingPortalSessionResponse,
  AckPrivacyNoticeResponse,
  RunIncrementalMemorySyncResponse,
  SetSyncEnabledResponse,
  SetMcpReadOnlyResponse
} from '@/core/messaging/account-sync-messages'
import type {
  GetExtensionCommandsResponse,
  NavigateActiveTabPayload,
  NavigateActiveTabResponse,
  OpenChromeShortcutsPageResponse,
  OpenRecallShellResponse
} from '@/core/messaging/commands-messages'
import type {
  BehaviorHistoryImportStatusResponse,
  ChromeBookmarkImportStatusResponse,
  ClearBehaviorHistoryResponse,
  ColdStartStatusResponse,
  EnsureChromeBookmarksImportedResponse,
  GenerateGettingStartedClueSamplesResponse,
  GetBookmarkVaultTreeResponse,
  ImportBehaviorHistoryResponse,
  ImportLocalMemoryMessage,
  ImportLocalMemoryResponse,
  BookmarkSyncStalenessResponse
} from '@/core/messaging/import-messages'
import type {
  ListMemoryItemsMessage,
  ListSelectableExcerptIdsMessage,
  ListSelectableExcerptIdsSuccessResponse,
  ListVaultUnionPageMessage,
  ListVaultUnionPageSuccessResponse,
  SearchVaultItemsMessage,
  GetMemoryItemMessage,
  DeleteMemoryItemMessage,
  DeleteMemoryItemsBatchMessage,
  DeleteMemoryItemsBatchSuccessResponse,
  CountVaultBatchSelectionMessage,
  CountVaultBatchSelectionSuccessResponse,
  DeleteVaultBatchSelectionChunkMessage,
  DeleteVaultBatchSelectionChunkSuccessResponse,
  BumpMemoryVaultRevisionSuccessResponse,
  UpdateMemoryTitleMessage,
  CompleteManualExcerptTitleMessage,
  RecordMemoryOpenMessage,
  RecordRecallDismissMessage,
  RecordRecallSettleMessage,
  ExportDetailExportMessage,
  CaptureManualTextExcerptMessage,
  CaptureRegionPreviewMessage,
  CaptureRegionPreviewResponse,
  CaptureTextExcerptMessage,
  RetryExcerptMediaRefMessage,
  GetExcerptMediaRepairInventoryMessage,
  GetExcerptMediaRepairInventorySuccessResponse,
  StartExcerptMediaRepairSuccessResponse,
  GetExcerptMediaRepairProgressSuccessResponse,
  CancelExcerptMediaRepairSuccessResponse,
  GetMemoryMediaUsageSuccessResponse,
  ClearPagePreviewCacheSuccessResponse,
  CaptureEchoOpenClickedMessage,
  CaptureEchoOpenClickedResponse,
  CaptureEchoShownMessage,
  CaptureEchoShownResponse,
  ResolveCaptureEchoMessage,
  ResolveCaptureEchoSuccessResponse,
  SelectionFindClickedMessage,
  SelectionFindClickedResponse,
  MemoryBackgroundResponse,
  MemoryItemErrorResponse
} from '@/core/messaging/memory-messages'
import type {
  GeneratePortraitClustersMessage,
  GeneratePortraitClustersResponse,
  GeneratePortraitNarrativeMessage,
  GeneratePortraitNarrativeResponse,
  GetPortraitSummaryResponse,
  GetRecallPageContextResponse,
  PortraitMutationResponse,
  PortraitPromoteOnConfirmMessage,
  PortraitRefuteOnDismissMessage,
  RecallBackgroundResponse,
  RecallCancelResponse,
  RecallWithClueMessage,
  ResolveClueUrlDisplayPayload,
  ResolveClueUrlDisplayResponse
} from '@/core/messaging/recall-messages'
import type {
  GetAiHostedQuotaResponse,
  GetUserSettingsResponse,
  UpdateUserSettingsMessage,
  UpdateUserSettingsResponse
} from '@/core/messaging/settings-messages'
import type {
  DeleteDualThreadContributedSketchesResponse,
  GetDualThreadLearningStatusResponse,
  MaybeUploadDualThreadSketchResponse
} from '@/core/messaging/dual-thread-messages'
import type { GetDailyReviewResponse } from '@/core/messaging/daily-review-messages'
import type {
  ClearAllPortraitUnderstandingResponse,
  CreateUserPreferenceResponse,
  DeletePortraitUnderstandingResponse,
  DeleteUserPreferenceResponse,
  ExportPersonalizationResponse,
  ListPortraitUnderstandingResponse,
  ListUserPreferencesResponse,
  OptimizePreferenceTextResponse,
  ParsePreferenceImportResponse,
  UpdateUserPreferenceResponse
} from '@/core/messaging/preference-messages'
import type { DeletePortraitUnderstandingMode } from '@/core/preferences/delete-portrait-understanding-mode'
import {
  classifyContentChannelCause,
  invokeContentChannelProbeHook
} from '@/infrastructure/dev-hooks/content-channel-probe-hook'

/** 向 Background 发送消息并返回响应。 */
export async function sendBackgroundMessage<TResponse extends BackgroundMessageResponse>(
  message: BackgroundMessage
): Promise<TResponse> {
  try {
    const response = await chrome.runtime.sendMessage(message)
    if (response === undefined) {
      return {
        ok: false,
        errorCode: 'MESSAGE_NO_RESPONSE',
        error: 'Background 无响应'
      } as TResponse
    }
    return response as TResponse
  } catch (error) {
    // DEV：页/content ↔ SW 通道断开 → 指纹探针（receiving_end / context_invalidated）
    const cause = classifyContentChannelCause(error)
    if (cause) {
      invokeContentChannelProbeHook({ cause })
    }
    return {
      ok: false,
      errorCode: 'MESSAGE_SEND_FAILED',
      ...(error instanceof Error ? { error: error.message } : {})
    } as TResponse
  }
}

/** Background 消息 type（与 MESSAGE_MAP / BackgroundMessage 对齐）。 */
export type MessageType = BackgroundMessageType

type MessageByType = {
  [M in BackgroundMessage as M['type']]: M
}

type PayloadOf<K extends MessageType> = MessageByType[K] extends { payload: infer P }
  ? P
  : MessageByType[K] extends { payload?: infer P }
    ? P | undefined
    : undefined

type HasRequiredPayload<K extends MessageType> = [MessageByType[K]] extends [{ payload?: infer _P }]
  ? [MessageByType[K]] extends [{ payload: infer _Q }]
    ? // required payload key present (not optional-only)
      undefined extends MessageByType[K]['payload']
      ? false
      : true
    : false
  : false

/** 泛型单入口：按 type 发 Background 消息（旧 wrapper 薄转发至此）。 */
export async function callBackground<K extends MessageType>(
  type: K,
  ...args: HasRequiredPayload<K> extends true ? [payload: PayloadOf<K>] : [payload?: PayloadOf<K>]
): Promise<BackgroundMessageResponse> {
  const payload = args[0]
  const message = (
    payload === undefined
      ? { scope: BACKGROUND_MESSAGE_SCOPE, type }
      : { scope: BACKGROUND_MESSAGE_SCOPE, type, payload }
  ) as BackgroundMessage
  return sendBackgroundMessage(message)
}

/**
 * @deprecated 改用 callBackground('RECALL_WITH_CLUE', payload)
 * 根据线索执行 Recall。
 */
export async function recallWithClue(
  payload: RecallWithClueMessage['payload']
): Promise<RecallBackgroundResponse> {
  return callBackground('RECALL_WITH_CLUE', payload) as Promise<RecallBackgroundResponse>
}

/**
 * @deprecated 改用 callBackground('RECALL_CANCEL', …) 显式取消 in-flight recall（Side Panel 提交新 clue 时同步发出）。 */
export async function cancelRecall(payload: {
  source: RecallWithClueMessage['payload']['source']
  recallId: string
}): Promise<RecallCancelResponse> {
  return callBackground('RECALL_CANCEL', payload) as Promise<RecallCancelResponse>
}

/**
 * @deprecated 改用 callBackground('GET_RECALL_PAGE_CONTEXT', …) composer 页上下文：读取当前浏览页域名（展示用）。 */
export async function getRecallPageContext(): Promise<GetRecallPageContextResponse> {
  return callBackground('GET_RECALL_PAGE_CONTEXT') as Promise<GetRecallPageContextResponse>
}

/**
 * @deprecated 改用 callBackground('RESOLVE_CLUE_URL_DISPLAY', …) composer URL 芯片：解析本机库 / 打开中 tab 的展示标题（不联网）。 */
export async function resolveClueUrlDisplay(
  payload: ResolveClueUrlDisplayPayload
): Promise<ResolveClueUrlDisplayResponse> {
  return callBackground(
    'RESOLVE_CLUE_URL_DISPLAY',
    payload
  ) as Promise<ResolveClueUrlDisplayResponse>
}

/**
 * @deprecated 改用 callBackground('LIST_MEMORY_ITEMS', …) 列出 MemoryItem（探活可用 limit: 1）。 */
export async function listMemoryItems(
  payload?: ListMemoryItemsMessage['payload']
): Promise<MemoryBackgroundResponse> {
  return callBackground('LIST_MEMORY_ITEMS', payload) as Promise<MemoryBackgroundResponse>
}

/** 全部 tab 两路游标归并分页（首屏 + 滚动续页；单页 O(limit)）。 */
export async function listVaultUnionPage(
  payload?: ListVaultUnionPageMessage['payload']
): Promise<ListVaultUnionPageSuccessResponse | MemoryItemErrorResponse> {
  return callBackground('LIST_VAULT_UNION_PAGE', payload) as Promise<
    ListVaultUnionPageSuccessResponse | MemoryItemErrorResponse
  >
}

/** 全部/摘录 tab 批量全选：轻量游标分页返回活跃摘录 ID。 */
export async function listSelectableExcerptIds(
  payload?: ListSelectableExcerptIdsMessage['payload']
): Promise<ListSelectableExcerptIdsSuccessResponse | MemoryItemErrorResponse> {
  return callBackground('LIST_SELECTABLE_EXCERPT_IDS', payload) as Promise<
    ListSelectableExcerptIdsSuccessResponse | MemoryItemErrorResponse
  >
}

/**
 * @deprecated 改用 callBackground('SEARCH_VAULT_ITEMS', …) Vault 全局关键词检索（Omnibox 本机打分；分页切片 + 全集 total）。 */
export async function searchVaultItems(
  payload: SearchVaultItemsMessage['payload']
): Promise<MemoryBackgroundResponse> {
  return callBackground('SEARCH_VAULT_ITEMS', payload) as Promise<MemoryBackgroundResponse>
}

/**
 * @deprecated 改用 callBackground('RESOLVE_CAPTURE_ECHO', …) 保存时回响：SW 查库+解析（content 不拖 resolve-capture-echo 闭包）。 */
export async function resolveCaptureEchoViaBackground(
  payload: ResolveCaptureEchoMessage['payload']
): Promise<ResolveCaptureEchoSuccessResponse | MemoryBackgroundResponse> {
  return callBackground('RESOLVE_CAPTURE_ECHO', payload) as Promise<
    ResolveCaptureEchoSuccessResponse | MemoryBackgroundResponse
  >
}

/**
 * @deprecated 改用 callBackground('CAPTURE_ECHO_SHOWN', …) 回响已展示后记 shown（返回 session 供点击配对）。 */
export async function recordCaptureEchoShownViaBackground(
  payload: CaptureEchoShownMessage['payload']
): Promise<CaptureEchoShownResponse | MemoryBackgroundResponse> {
  return callBackground('CAPTURE_ECHO_SHOWN', payload) as Promise<
    CaptureEchoShownResponse | MemoryBackgroundResponse
  >
}

/**
 * @deprecated 改用 callBackground('CAPTURE_ECHO_OPEN_CLICKED', …) 回响「展开参考」点击埋点。 */
export async function recordCaptureEchoOpenClickedViaBackground(
  payload: CaptureEchoOpenClickedMessage['payload']
): Promise<CaptureEchoOpenClickedResponse | MemoryBackgroundResponse> {
  return callBackground('CAPTURE_ECHO_OPEN_CLICKED', payload) as Promise<
    CaptureEchoOpenClickedResponse | MemoryBackgroundResponse
  >
}

/**
 * @deprecated 改用 callBackground('SELECTION_FIND_CLICKED', …) 划词「用这段来找」点击埋点（仅 source；content 不拖 analytics）。 */
export async function recordSelectionFindClickedViaBackground(
  payload: SelectionFindClickedMessage['payload']
): Promise<SelectionFindClickedResponse | MemoryBackgroundResponse> {
  return callBackground('SELECTION_FIND_CLICKED', payload) as Promise<
    SelectionFindClickedResponse | MemoryBackgroundResponse
  >
}

/**
 * @deprecated 改用 callBackground('LIST_AUTO_EXTRACT_INDEX', …) 「已提炼」徽标轻量索引（仅 id + sourceUrl）。 */
export async function listAutoExtractIndex(): Promise<MemoryBackgroundResponse> {
  return callBackground('LIST_AUTO_EXTRACT_INDEX') as Promise<MemoryBackgroundResponse>
}

/**
 * @deprecated 改用 callBackground('CAPTURE_TEXT_EXCERPT', …) 捕获页面选区摘录（Getting Started / 扩展页等）。 */
export async function captureTextExcerpt(
  payload: CaptureTextExcerptMessage['payload']
): Promise<MemoryBackgroundResponse> {
  return callBackground('CAPTURE_TEXT_EXCERPT', payload) as Promise<MemoryBackgroundResponse>
}

/**
 * @deprecated 改用 callBackground('CAPTURE_MANUAL_TEXT_EXCERPT', …) Vault 手动录入摘录（正文 + 可选来源 + 可选附注）。 */
export async function captureManualTextExcerpt(
  payload: CaptureManualTextExcerptMessage['payload']
): Promise<MemoryBackgroundResponse> {
  return callBackground('CAPTURE_MANUAL_TEXT_EXCERPT', payload) as Promise<MemoryBackgroundResponse>
}

/**
 * @deprecated 改用 callBackground('CAPTURE_REGION_PREVIEW', …) 框选确认层：保存前裁剪预览（只回传 dataUrl，不入库）。 */
export async function captureRegionPreview(
  payload: CaptureRegionPreviewMessage['payload']
): Promise<CaptureRegionPreviewResponse> {
  return callBackground('CAPTURE_REGION_PREVIEW', payload) as Promise<CaptureRegionPreviewResponse>
}

/**
 * @deprecated 改用 callBackground('GET_MEMORY_ITEM', …) 按 id 读取 MemoryItem。 */
export async function getMemoryItem(
  payload: GetMemoryItemMessage['payload']
): Promise<MemoryBackgroundResponse> {
  return callBackground('GET_MEMORY_ITEM', payload) as Promise<MemoryBackgroundResponse>
}

/**
 * @deprecated 改用 callBackground('KICK_MEDIA_BYTE_DOWNLOAD', …) 手动重试摘录媒体 / 点按保存 http 图（不等待抓取）。 */
export async function kickMediaByteDownload(payload?: {
  memoryItemId?: string
}): Promise<MemoryBackgroundResponse> {
  return callBackground('KICK_MEDIA_BYTE_DOWNLOAD', payload) as Promise<MemoryBackgroundResponse>
}

/**
 * @deprecated 改用 callBackground('RETRY_EXCERPT_MEDIA_REF', …)
 */
export async function retryExcerptMediaRef(
  payload: RetryExcerptMediaRefMessage['payload']
): Promise<MemoryBackgroundResponse> {
  return callBackground('RETRY_EXCERPT_MEDIA_REF', payload) as Promise<MemoryBackgroundResponse>
}

/**
 * @deprecated 改用 callBackground('GET_EXCERPT_MEDIA_REPAIR_INVENTORY', …) 存量摘录媒体盘点（只读、无网络）。 */
export async function getExcerptMediaRepairInventory(
  payload?: GetExcerptMediaRepairInventoryMessage['payload']
): Promise<GetExcerptMediaRepairInventorySuccessResponse | MemoryItemErrorResponse> {
  return callBackground('GET_EXCERPT_MEDIA_REPAIR_INVENTORY', payload) as Promise<
    GetExcerptMediaRepairInventorySuccessResponse | MemoryItemErrorResponse
  >
}

/**
 * @deprecated 改用 callBackground('START_EXCERPT_MEDIA_REPAIR', …) 启动存量摘录媒体一键修复。 */
export async function startExcerptMediaRepair(): Promise<
  StartExcerptMediaRepairSuccessResponse | MemoryItemErrorResponse
> {
  return callBackground('START_EXCERPT_MEDIA_REPAIR') as Promise<
    StartExcerptMediaRepairSuccessResponse | MemoryItemErrorResponse
  >
}

/**
 * @deprecated 改用 callBackground('GET_EXCERPT_MEDIA_REPAIR_PROGRESS', …) 查询一键修复进度。 */
export async function getExcerptMediaRepairProgress(): Promise<
  GetExcerptMediaRepairProgressSuccessResponse | MemoryItemErrorResponse
> {
  return callBackground('GET_EXCERPT_MEDIA_REPAIR_PROGRESS') as Promise<
    GetExcerptMediaRepairProgressSuccessResponse | MemoryItemErrorResponse
  >
}

/**
 * @deprecated 改用 callBackground('CANCEL_EXCERPT_MEDIA_REPAIR', …) 取消一键修复。 */
export async function cancelExcerptMediaRepair(): Promise<
  CancelExcerptMediaRepairSuccessResponse | MemoryItemErrorResponse
> {
  return callBackground('CANCEL_EXCERPT_MEDIA_REPAIR') as Promise<
    CancelExcerptMediaRepairSuccessResponse | MemoryItemErrorResponse
  >
}

/**
 * @deprecated 改用 callBackground('GET_MEMORY_MEDIA_USAGE', …) 本机媒体用量。 */
export async function getMemoryMediaUsage(): Promise<
  GetMemoryMediaUsageSuccessResponse | MemoryItemErrorResponse
> {
  return callBackground('GET_MEMORY_MEDIA_USAGE') as Promise<
    GetMemoryMediaUsageSuccessResponse | MemoryItemErrorResponse
  >
}

/**
 * @deprecated 改用 callBackground('CLEAR_PAGE_PREVIEW_CACHE', …) 清理可重建 page preview 缓存。 */
export async function clearPagePreviewCache(): Promise<
  ClearPagePreviewCacheSuccessResponse | MemoryItemErrorResponse
> {
  return callBackground('CLEAR_PAGE_PREVIEW_CACHE') as Promise<
    ClearPagePreviewCacheSuccessResponse | MemoryItemErrorResponse
  >
}

/**
 * @deprecated 改用 callBackground('DELETE_MEMORY_ITEM', …) 软删 MemoryItem（摘录 / 书签；书签仅删 Yiveno 记忆，不动 Chrome）。 */
export async function deleteMemoryItem(
  payload: DeleteMemoryItemMessage['payload']
): Promise<MemoryBackgroundResponse> {
  return callBackground('DELETE_MEMORY_ITEM', payload) as Promise<MemoryBackgroundResponse>
}

/** 批量软删 MemoryItem（分块单事务；书签先批量写墓碑再软删）。 */
export async function deleteMemoryItemsBatch(
  payload: DeleteMemoryItemsBatchMessage['payload']
): Promise<DeleteMemoryItemsBatchSuccessResponse | MemoryItemErrorResponse> {
  return callBackground('DELETE_MEMORY_ITEMS_BATCH', payload) as Promise<
    DeleteMemoryItemsBatchSuccessResponse | MemoryItemErrorResponse
  >
}

/** 金库 all-matching 选中计数（描述符 + 排除集 + 水位）。 */
export async function countVaultBatchSelection(
  payload: CountVaultBatchSelectionMessage['payload']
): Promise<CountVaultBatchSelectionSuccessResponse | MemoryItemErrorResponse> {
  return callBackground('COUNT_VAULT_BATCH_SELECTION', payload) as Promise<
    CountVaultBatchSelectionSuccessResponse | MemoryItemErrorResponse
  >
}

/** 金库 all-matching 分块删除（SW 按筛选扫 IDB + softDeleteMany）。 */
export async function deleteVaultBatchSelectionChunk(
  payload: DeleteVaultBatchSelectionChunkMessage['payload']
): Promise<DeleteVaultBatchSelectionChunkSuccessResponse | MemoryItemErrorResponse> {
  return callBackground('DELETE_VAULT_BATCH_SELECTION_CHUNK', payload) as Promise<
    DeleteVaultBatchSelectionChunkSuccessResponse | MemoryItemErrorResponse
  >
}

/**
 * @deprecated 改用 callBackground('BUMP_MEMORY_VAULT_REVISION', …) 批删收尾统一 bump 库修订信号。 */
export async function bumpMemoryVaultRevisionSignal(): Promise<
  BumpMemoryVaultRevisionSuccessResponse | MemoryItemErrorResponse
> {
  return callBackground('BUMP_MEMORY_VAULT_REVISION') as Promise<
    BumpMemoryVaultRevisionSuccessResponse | MemoryItemErrorResponse
  >
}

/**
 * @deprecated 改用 callBackground('UPDATE_MEMORY_TITLE', …) 更新手动摘录正式标题（titleSource=user；SW 侧 force 重排 embedding）。 */
export async function updateMemoryTitle(
  payload: UpdateMemoryTitleMessage['payload']
): Promise<MemoryBackgroundResponse> {
  return callBackground('UPDATE_MEMORY_TITLE', payload) as Promise<MemoryBackgroundResponse>
}

/**
 * @deprecated 改用 callBackground('COMPLETE_MANUAL_EXCERPT_TITLE', …) 手动摘录弹窗轻量命题标题（SW → Worker enrichment/title）。 */
export async function completeManualExcerptTitle(
  payload: CompleteManualExcerptTitleMessage['payload']
): Promise<MemoryBackgroundResponse> {
  return callBackground(
    'COMPLETE_MANUAL_EXCERPT_TITLE',
    payload
  ) as Promise<MemoryBackgroundResponse>
}

/**
 * @deprecated 改用 callBackground('LIST_NOTE_ENTRIES', …) 列出条目附注时间轴存活节点。 */
export async function listNoteEntries(
  payload: import('@/core/messaging/memory-messages').ListNoteEntriesMessage['payload']
): Promise<MemoryBackgroundResponse> {
  return callBackground('LIST_NOTE_ENTRIES', payload) as Promise<MemoryBackgroundResponse>
}

/**
 * @deprecated 改用 callBackground('ADD_NOTE_ENTRY', …) 追加附注时间轴节点。 */
export async function addNoteEntry(
  payload: import('@/core/messaging/memory-messages').AddNoteEntryMessage['payload']
): Promise<MemoryBackgroundResponse> {
  return callBackground('ADD_NOTE_ENTRY', payload) as Promise<MemoryBackgroundResponse>
}

/**
 * @deprecated 改用 callBackground('UPDATE_NOTE_ENTRY', …) 编辑附注时间轴节点正文。 */
export async function updateNoteEntry(
  payload: import('@/core/messaging/memory-messages').UpdateNoteEntryMessage['payload']
): Promise<MemoryBackgroundResponse> {
  return callBackground('UPDATE_NOTE_ENTRY', payload) as Promise<MemoryBackgroundResponse>
}

/**
 * @deprecated 改用 callBackground('DELETE_NOTE_ENTRY', …) 删除附注时间轴节点（墓碑）。 */
export async function deleteNoteEntry(
  payload: import('@/core/messaging/memory-messages').DeleteNoteEntryMessage['payload']
): Promise<MemoryBackgroundResponse> {
  return callBackground('DELETE_NOTE_ENTRY', payload) as Promise<MemoryBackgroundResponse>
}

/**
 * @deprecated 改用 callBackground('RECORD_MEMORY_OPEN', …) 记录 MemoryItem 打开（openCount / lastOpenedAt）。 */
export async function recordMemoryOpen(
  payload: RecordMemoryOpenMessage['payload']
): Promise<MemoryBackgroundResponse> {
  return callBackground('RECORD_MEMORY_OPEN', payload) as Promise<MemoryBackgroundResponse>
}

/**
 * @deprecated 改用 callBackground('RECORD_RECALL_DISMISS', …) 记录否定反馈（dismissCount）。 */
export async function recordRecallDismiss(
  payload: RecordRecallDismissMessage['payload']
): Promise<MemoryBackgroundResponse> {
  return callBackground('RECORD_RECALL_DISMISS', payload) as Promise<MemoryBackgroundResponse>
}

/**
 * @deprecated 改用 callBackground('PORTRAIT_PROMOTE_ON_CONFIRM', …) 打开确认 → B 层画像晋升。 */
export async function portraitPromoteOnConfirm(
  payload: PortraitPromoteOnConfirmMessage['payload']
): Promise<PortraitMutationResponse> {
  return callBackground('PORTRAIT_PROMOTE_ON_CONFIRM', payload) as Promise<PortraitMutationResponse>
}

/**
 * @deprecated 改用 callBackground('PORTRAIT_REFUTE_ON_DISMISS', …) dismiss → B 层画像矛盾。 */
export async function portraitRefuteOnDismiss(
  payload: PortraitRefuteOnDismissMessage['payload']
): Promise<PortraitMutationResponse> {
  return callBackground('PORTRAIT_REFUTE_ON_DISMISS', payload) as Promise<PortraitMutationResponse>
}

/**
 * @deprecated 改用 callBackground('PORTRAIT_APPROVE_FACT', …) 批准推断画像事实。 */
export async function portraitApproveFact(factId: string): Promise<PortraitMutationResponse> {
  return callBackground('PORTRAIT_APPROVE_FACT', { factId }) as Promise<PortraitMutationResponse>
}

/**
 * @deprecated 改用 callBackground('PORTRAIT_DECLINE_FACT', …) 忽略推断画像事实。 */
export async function portraitDeclineFact(factId: string): Promise<PortraitMutationResponse> {
  return callBackground('PORTRAIT_DECLINE_FACT', { factId }) as Promise<PortraitMutationResponse>
}

/**
 * @deprecated 改用 callBackground('GET_PORTRAIT_SUMMARY', …) 画像常驻入口：本机直达摘要，不经意图解析。 */
export async function getPortraitSummary(): Promise<GetPortraitSummaryResponse> {
  return callBackground('GET_PORTRAIT_SUMMARY') as Promise<GetPortraitSummaryResponse>
}

/**
 * @deprecated 改用 callBackground('GENERATE_PORTRAIT_CLUSTERS', …) 画像待确认项语义聚类（SW 执行 application 层）。 */
export async function generatePortraitClustersViaBackground(
  payload: GeneratePortraitClustersMessage['payload']
): Promise<GeneratePortraitClustersResponse> {
  return callBackground(
    'GENERATE_PORTRAIT_CLUSTERS',
    payload
  ) as Promise<GeneratePortraitClustersResponse>
}

/**
 * @deprecated 改用 callBackground('GENERATE_PORTRAIT_NARRATIVE', …) 画像总述叙事（SW 执行 application 层）。 */
export async function generatePortraitNarrativeViaBackground(
  payload: GeneratePortraitNarrativeMessage['payload']
): Promise<GeneratePortraitNarrativeResponse> {
  return callBackground(
    'GENERATE_PORTRAIT_NARRATIVE',
    payload
  ) as Promise<GeneratePortraitNarrativeResponse>
}

/**
 * @deprecated 改用 callBackground('RECORD_RECALL_SETTLE', …) 记录 settled 正例（settledCount · §7.2）。 */
export async function recordRecallSettle(
  payload: RecordRecallSettleMessage['payload']
): Promise<MemoryBackgroundResponse> {
  return callBackground('RECORD_RECALL_SETTLE', payload) as Promise<MemoryBackgroundResponse>
}

/**
 * @deprecated 改用 callBackground('EXPORT_DETAIL_EXPORT', …) 多选导出 detail export（§5.10.4；≥1 条）。 */
export async function exportDetailExport(
  payload: ExportDetailExportMessage['payload']
): Promise<MemoryBackgroundResponse> {
  return callBackground('EXPORT_DETAIL_EXPORT', payload) as Promise<MemoryBackgroundResponse>
}

/**
 * @deprecated 改用 callBackground('GET_CHROME_BOOKMARK_IMPORT_STATUS', …) 查询 Chrome 书签同步首次全量进度（消息 type 字面见 import-messages 保留理由）。 */
export async function fetchChromeBookmarkImportStatus(): Promise<ChromeBookmarkImportStatusResponse> {
  return callBackground(
    'GET_CHROME_BOOKMARK_IMPORT_STATUS'
  ) as Promise<ChromeBookmarkImportStatusResponse>
}

/**
 * @deprecated 改用 callBackground('ENSURE_CHROME_BOOKMARKS_IMPORTED', …) Vault 重试 / 内部 ensure：续跑书签首次全量（非用户面「重新导入」按钮）。 */
export async function ensureChromeBookmarksImportedMessage(): Promise<EnsureChromeBookmarksImportedResponse> {
  return callBackground(
    'ENSURE_CHROME_BOOKMARKS_IMPORTED'
  ) as Promise<EnsureChromeBookmarksImportedResponse>
}

/**
 * @deprecated 改用 callBackground('GET_BEHAVIOR_HISTORY_IMPORT_STATUS', …) 查询浏览习惯开关态与读取进度。 */
export async function fetchBehaviorHistoryImportStatus(): Promise<BehaviorHistoryImportStatusResponse> {
  return callBackground(
    'GET_BEHAVIOR_HISTORY_IMPORT_STATUS'
  ) as Promise<BehaviorHistoryImportStatusResponse>
}

/**
 * @deprecated 改用 callBackground('IMPORT_BEHAVIOR_HISTORY', …) Settings：触发浏览习惯读取（权限须已在页面手势内 request）。 */
export async function importBehaviorHistoryMessage(): Promise<ImportBehaviorHistoryResponse> {
  return callBackground('IMPORT_BEHAVIOR_HISTORY') as Promise<ImportBehaviorHistoryResponse>
}

/**
 * @deprecated 改用 callBackground('CLEAR_BEHAVIOR_HISTORY', …) Settings：清除当前 owner 行为数据。 */
export async function clearBehaviorHistoryMessage(): Promise<ClearBehaviorHistoryResponse> {
  return callBackground('CLEAR_BEHAVIOR_HISTORY') as Promise<ClearBehaviorHistoryResponse>
}

/**
 * @deprecated 改用 callBackground('GET_BOOKMARK_SYNC_STALENESS', …) 同步关时未进库的 Chrome 书签叶子数（只读；面板打开探针一次）。 */
export async function fetchBookmarkSyncStaleness(): Promise<BookmarkSyncStalenessResponse> {
  return callBackground('GET_BOOKMARK_SYNC_STALENESS') as Promise<BookmarkSyncStalenessResponse>
}

/**
 * @deprecated 改用 callBackground('IMPORT_LOCAL_MEMORY', …) 恢复本地 Backup JSON（含 L3）。 */
export async function importLocalMemory(
  payload: ImportLocalMemoryMessage['payload']
): Promise<ImportLocalMemoryResponse> {
  return callBackground('IMPORT_LOCAL_MEMORY', payload) as Promise<ImportLocalMemoryResponse>
}

/**
 * @deprecated 改用 callBackground('GET_COLD_START_STATUS', …) 查询冷启动三阶段门禁进度。 */
export async function fetchColdStartStatus(): Promise<ColdStartStatusResponse> {
  return callBackground('GET_COLD_START_STATUS') as Promise<ColdStartStatusResponse>
}

/**
 * @deprecated 改用 callBackground('GENERATE_GETTING_STARTED_CLUE_SAMPLES', …) Getting Started：生成示意 clue（LLM 一次 4 条；失败回退模板）。 */
export async function generateGettingStartedClueSamplesMessage(options?: {
  fallbackClue?: string
}): Promise<GenerateGettingStartedClueSamplesResponse> {
  return callBackground('GENERATE_GETTING_STARTED_CLUE_SAMPLES', {
    ...(options?.fallbackClue !== undefined ? { fallbackClue: options.fallbackClue } : {})
  }) as Promise<GenerateGettingStartedClueSamplesResponse>
}

/**
 * @deprecated 改用 callBackground('GET_BOOKMARK_VAULT_TREE', …) 读取金库书签目录树（Chrome 结构 + Memory 对齐）。 */
export async function fetchBookmarkVaultTree(options?: {
  clientHash?: string | undefined
}): Promise<GetBookmarkVaultTreeResponse> {
  return callBackground('GET_BOOKMARK_VAULT_TREE', {
    ...(options?.clientHash !== undefined ? { clientHash: options.clientHash } : {})
  }) as Promise<GetBookmarkVaultTreeResponse>
}

/**
 * @deprecated 改用 callBackground('GET_EXTENSION_COMMANDS', …) 读取扩展命令与当前快捷键。 */
export async function fetchExtensionCommands(): Promise<GetExtensionCommandsResponse> {
  return callBackground('GET_EXTENSION_COMMANDS') as Promise<GetExtensionCommandsResponse>
}

/**
 * @deprecated 改用 callBackground('OPEN_CHROME_SHORTCUTS_PAGE', …) 打开 Chrome 原生快捷键设置页。 */
export async function openChromeShortcutsPage(): Promise<OpenChromeShortcutsPageResponse> {
  return callBackground('OPEN_CHROME_SHORTCUTS_PAGE') as Promise<OpenChromeShortcutsPageResponse>
}

/**
 * @deprecated 改用 callBackground('OPEN_RECALL_SHELL', …)
 * 打开 Recall Side Panel（划词等 content script → SW；扩展页应本页直调 sidePanel.open）。
 * 划选预填：传 `clue` + `autoSubmit:false`，由 SW 先开火开壳再写 session（勿在 content 先 await storage）。
 */
export async function openRecallShell(options?: {
  clue?: string
  autoSubmit?: boolean
}): Promise<OpenRecallShellResponse> {
  return callBackground('OPEN_RECALL_SHELL', {
    ...(options?.clue !== undefined ? { clue: options.clue } : {}),
    ...(options?.autoSubmit === false ? { autoSubmit: false } : {})
  }) as Promise<OpenRecallShellResponse>
}

/**
 * @deprecated 改用 callBackground('NAVIGATE_ACTIVE_TAB', …) 在活动标签（或新标签）打开 URL；Side Panel 结果卡默认复用当前页。 */
export async function navigateActiveTab(
  payload: NavigateActiveTabPayload
): Promise<NavigateActiveTabResponse> {
  return callBackground('NAVIGATE_ACTIVE_TAB', payload) as Promise<NavigateActiveTabResponse>
}

/**
 * @deprecated 改用 callBackground('GET_USER_SETTINGS', …) 读取用户设置。 */
export async function fetchUserSettings(): Promise<GetUserSettingsResponse> {
  return callBackground('GET_USER_SETTINGS') as Promise<GetUserSettingsResponse>
}

/**
 * @deprecated 改用 callBackground('GET_AI_HOSTED_QUOTA', …) 读取托管 Clue LLM 配额（登录或安装级试用令牌；可选 force）。 */
export async function fetchAiHostedQuota(options?: {
  refresh?: boolean
  forceReason?:
    | 'user_explicit_retry'
    | 'post_checkout_return'
    | 'billing_portal_return'
    | 'sensitive_gate_check'
    | 'auth_401_recovery'
    | 'mutation_reconcile'
}): Promise<GetAiHostedQuotaResponse> {
  return callBackground('GET_AI_HOSTED_QUOTA', {
    ...(options?.refresh ? { refresh: true } : {}),
    ...(options?.forceReason ? { forceReason: options.forceReason } : {})
  }) as Promise<GetAiHostedQuotaResponse>
}

/**
 * @deprecated 改用 callBackground('UPDATE_USER_SETTINGS', …) 更新用户设置。 */
export async function updateUserSettings(
  payload: UpdateUserSettingsMessage['payload']
): Promise<UpdateUserSettingsResponse> {
  return callBackground('UPDATE_USER_SETTINGS', payload) as Promise<UpdateUserSettingsResponse>
}

/**
 * @deprecated 改用 callBackground('GET_AUTH_STATE', …) 读取登录态与同步偏好。 */
export async function fetchAuthState(): Promise<GetAuthStateResponse> {
  return callBackground('GET_AUTH_STATE') as Promise<GetAuthStateResponse>
}

/**
 * @deprecated 改用 callBackground('ENSURE_TRIAL_TOKEN_BACKGROUND', …) Side Panel：准备阶段补触发试用令牌（fire-and-forget）。 */
export async function ensureTrialTokenBackground(): Promise<
  { ok: true } | { ok: false; errorCode?: string; error?: string }
> {
  return callBackground('ENSURE_TRIAL_TOKEN_BACKGROUND') as Promise<
    { ok: true } | { ok: false; errorCode?: string; error?: string }
  >
}

/**
 * @deprecated 改用 callBackground('AUTH_SIGN_IN', …) OAuth 登录（打开官网登录页；session 由官网回传）。 */
export async function authSignIn(): Promise<AuthSignInResponse> {
  return callBackground('AUTH_SIGN_IN') as Promise<AuthSignInResponse>
}

/**
 * @deprecated 改用 callBackground('AUTH_SIGN_OUT', …) 退出登录（须指定对本机该账号 Memory 的处理策略）。 */
export async function authSignOut(
  mode: AuthSignOutMode,
  options?: { deleteLocalExcerpts?: boolean }
): Promise<AuthSignOutResponse> {
  return callBackground('AUTH_SIGN_OUT', {
    mode,
    ...(options?.deleteLocalExcerpts === true ? { deleteLocalExcerpts: true } : {})
  }) as Promise<AuthSignOutResponse>
}

/**
 * @deprecated 改用 callBackground('GET_SYNC_STATUS', …) 读取本机/云端同步状态。`includeRemote: false` 仅本机计数零网络。 */
export async function fetchSyncStatus(options?: {
  includeRemote?: boolean
}): Promise<GetSyncStatusResponse> {
  return callBackground(
    'GET_SYNC_STATUS',
    options?.includeRemote === false ? { includeRemote: false } : undefined
  ) as Promise<GetSyncStatusResponse>
}

/**
 * @deprecated 改用 callBackground('GET_LOGIN_MIGRATION_STATUS', …) 登录迁移门闸状态（ADR-018）。 */
export async function fetchLoginMigrationStatus(): Promise<GetLoginMigrationStatusResponse> {
  return callBackground('GET_LOGIN_MIGRATION_STATUS') as Promise<GetLoginMigrationStatusResponse>
}

/**
 * @deprecated 改用 callBackground('RESOLVE_LOGIN_MIGRATION', …) 执行登录迁移：Import / Export / Delete。 */
export async function resolveLoginMigration(
  action: LoginMigrationAction
): Promise<ResolveLoginMigrationResponse> {
  return callBackground('RESOLVE_LOGIN_MIGRATION', {
    action
  }) as Promise<ResolveLoginMigrationResponse>
}

/**
 * @deprecated 改用 callBackground('SET_SYNC_ENABLED', …) 开关云同步。 */
export async function setSyncEnabled(enabled: boolean): Promise<SetSyncEnabledResponse> {
  return callBackground('SET_SYNC_ENABLED', { enabled }) as Promise<SetSyncEnabledResponse>
}

/**
 * @deprecated 改用 callBackground('SET_MCP_READ_ONLY', …) 同步只读 MCP 开关到 Worker（未登录时仅本机生效）。 */
export async function setMcpReadOnly(enabled: boolean): Promise<SetMcpReadOnlyResponse> {
  return callBackground('SET_MCP_READ_ONLY', { enabled }) as Promise<SetMcpReadOnlyResponse>
}

/**
 * @deprecated 改用 callBackground('RUN_INCREMENTAL_MEMORY_SYNC', …) 立即跑一轮增量云同步（与定时闹钟同路径）。 */
export async function runIncrementalMemorySync(options?: {
  flushMediaUploadForSignOut?: boolean
}): Promise<RunIncrementalMemorySyncResponse> {
  return callBackground('RUN_INCREMENTAL_MEMORY_SYNC', {
    userInitiated: true,
    ...(options?.flushMediaUploadForSignOut === true ? { flushMediaUploadForSignOut: true } : {})
  }) as Promise<RunIncrementalMemorySyncResponse>
}

/**
 * @deprecated 改用 callBackground('ACK_PRIVACY_NOTICE', …) 确认当前版本隐私说明。 */
export async function ackPrivacyNotice(): Promise<AckPrivacyNoticeResponse> {
  return callBackground('ACK_PRIVACY_NOTICE') as Promise<AckPrivacyNoticeResponse>
}

/**
 * @deprecated 改用 callBackground('DELETE_CLOUD_MEMORY', …) 删除云端全部记忆（默认不动本机）。 */
export async function deleteCloudMemory(): Promise<DeleteCloudMemoryResponse> {
  return callBackground('DELETE_CLOUD_MEMORY') as Promise<DeleteCloudMemoryResponse>
}

/**
 * @deprecated 改用 callBackground('DELETE_ACCOUNT', …) 删除账号（云端 + Auth + 本机当前账号桶 + 退登）。 */
export async function deleteAccount(): Promise<DeleteAccountResponse> {
  return callBackground('DELETE_ACCOUNT') as Promise<DeleteAccountResponse>
}

/**
 * @deprecated 改用 callBackground('CLEAR_LOCAL_MEMORY', …) 清除当前 owner 本机全部记忆（不动 Chrome 原生书签）。 */
export async function clearLocalMemory(): Promise<ClearLocalMemoryResponse> {
  return callBackground('CLEAR_LOCAL_MEMORY') as Promise<ClearLocalMemoryResponse>
}

/**
 * @deprecated 改用 callBackground('CLEAR_LOCAL_RECALL_ADAPTATION', …) 仅清除本机 Recall 适应信号（Outcome 对 + TTE 环；不删库）。 */
export async function clearLocalRecallAdaptation(): Promise<ClearLocalRecallAdaptationResponse> {
  return callBackground(
    'CLEAR_LOCAL_RECALL_ADAPTATION'
  ) as Promise<ClearLocalRecallAdaptationResponse>
}

/**
 * @deprecated 改用 callBackground('GET_DUAL_THREAD_LEARNING_STATUS', …) 暗线：读取学习记录草图 + 贡献状态（Settings privacy）。 */
export async function fetchDualThreadLearningStatus(): Promise<GetDualThreadLearningStatusResponse> {
  return callBackground(
    'GET_DUAL_THREAD_LEARNING_STATUS'
  ) as Promise<GetDualThreadLearningStatusResponse>
}

/**
 * @deprecated 改用 callBackground('DELETE_DUAL_THREAD_CONTRIBUTED_SKETCHES', …) 暗线：删除已贡献的匿名汇总。 */
export async function deleteDualThreadContributedSketches(): Promise<DeleteDualThreadContributedSketchesResponse> {
  return callBackground(
    'DELETE_DUAL_THREAD_CONTRIBUTED_SKETCHES'
  ) as Promise<DeleteDualThreadContributedSketchesResponse>
}

/**
 * @deprecated 改用 callBackground('MAYBE_UPLOAD_DUAL_THREAD_SKETCH', …) 暗线：按门禁尝试上传匿名汇总（启动 / Side Panel；失败静默）。 */
export async function maybeUploadDualThreadSketch(): Promise<MaybeUploadDualThreadSketchResponse> {
  return callBackground(
    'MAYBE_UPLOAD_DUAL_THREAD_SKETCH'
  ) as Promise<MaybeUploadDualThreadSketchResponse>
}

/**
 * @deprecated 改用 callBackground('GET_DAILY_REVIEW', …) Dreaming 每日回顾（楔子 #1 · 只读；日期由 SW 按本地时区算）。 */
export async function fetchDailyReview(): Promise<GetDailyReviewResponse> {
  return callBackground('GET_DAILY_REVIEW') as Promise<GetDailyReviewResponse>
}

/**
 * @deprecated 改用 callBackground('GET_SUBSCRIPTION_STATUS', …) 读取本机订阅快照（可选强制刷新 / 对账）。 */
export async function fetchSubscriptionStatus(options?: {
  refresh?: boolean
  forceReason?:
    | 'user_explicit_retry'
    | 'post_checkout_return'
    | 'billing_portal_return'
    | 'sensitive_gate_check'
    | 'auth_401_recovery'
    | 'mutation_reconcile'
  reconcile?: boolean
}): Promise<GetSubscriptionStatusResponse> {
  return callBackground(
    'GET_SUBSCRIPTION_STATUS',
    options?.refresh || options?.forceReason || options?.reconcile
      ? {
          ...(options.refresh ? { refresh: true } : {}),
          ...(options.forceReason ? { forceReason: options.forceReason } : {}),
          ...(options.reconcile ? { reconcile: true } : {})
        }
      : undefined
  ) as Promise<GetSubscriptionStatusResponse>
}

/**
 * @deprecated 改用 callBackground('GET_PREFERRED_NAME', …) 拉取账号称呼（远端优先）。 */
export async function fetchPreferredName(): Promise<GetPreferredNameResponse> {
  return callBackground('GET_PREFERRED_NAME') as Promise<GetPreferredNameResponse>
}

/**
 * @deprecated 改用 callBackground('UPDATE_PREFERRED_NAME', …) 更新账号称呼（空白=清空）。 */
export async function updatePreferredName(payload: {
  preferredName: string
}): Promise<UpdatePreferredNameResponse> {
  return callBackground('UPDATE_PREFERRED_NAME', payload) as Promise<UpdatePreferredNameResponse>
}

/**
 * @deprecated 改用 callBackground('LIST_ACCOUNT_DEVICES', …) 列出本账号设备（正式登录）。 */
export async function listAccountDevices(): Promise<ListAccountDevicesResponse> {
  return callBackground('LIST_ACCOUNT_DEVICES') as Promise<ListAccountDevicesResponse>
}

/**
 * @deprecated 改用 callBackground('RENAME_ACCOUNT_DEVICE', …) 改设备显示名。 */
export async function renameAccountDevice(payload: {
  deviceId: string
  name: string
}): Promise<RenameAccountDeviceResponse> {
  return callBackground('RENAME_ACCOUNT_DEVICE', payload) as Promise<RenameAccountDeviceResponse>
}

/**
 * @deprecated 改用 callBackground('REVOKE_ACCOUNT_DEVICE', …) 撤销其它设备。 */
export async function revokeAccountDevice(payload: {
  deviceId: string
}): Promise<RevokeAccountDeviceResponse> {
  return callBackground('REVOKE_ACCOUNT_DEVICE', payload) as Promise<RevokeAccountDeviceResponse>
}

/**
 * @deprecated 改用 callBackground('CREATE_BILLING_PORTAL_SESSION', …) 打开 Dodo Customer Portal（SW 取链接并新开标签）。 */
export async function createBillingPortalSession(): Promise<CreateBillingPortalSessionResponse> {
  return callBackground(
    'CREATE_BILLING_PORTAL_SESSION'
  ) as Promise<CreateBillingPortalSessionResponse>
}

/**
 * @deprecated 改用 callBackground('LIST_USER_PREFERENCES', …) 列出亲写偏好段。 */
export async function listUserPreferences(): Promise<ListUserPreferencesResponse> {
  return callBackground('LIST_USER_PREFERENCES') as Promise<ListUserPreferencesResponse>
}

/**
 * @deprecated 改用 callBackground('CREATE_USER_PREFERENCE', …) 新建亲写偏好段（可选芯片）。 */
export async function createUserPreference(payload: {
  text: string
  chips?: string[]
}): Promise<CreateUserPreferenceResponse> {
  return callBackground('CREATE_USER_PREFERENCE', payload) as Promise<CreateUserPreferenceResponse>
}

/**
 * @deprecated 改用 callBackground('UPDATE_USER_PREFERENCE', …) 更新亲写偏好原文（可选芯片：自动提炼写入）。 */
export async function updateUserPreference(payload: {
  id: string
  text: string
  chips?: string[]
}): Promise<UpdateUserPreferenceResponse> {
  return callBackground('UPDATE_USER_PREFERENCE', payload) as Promise<UpdateUserPreferenceResponse>
}

/**
 * @deprecated 改用 callBackground('DELETE_USER_PREFERENCE', …) 删除亲写偏好段。 */
export async function deleteUserPreference(payload: {
  id: string
  alsoDeleteChips?: boolean
}): Promise<DeleteUserPreferenceResponse> {
  return callBackground('DELETE_USER_PREFERENCE', payload) as Promise<DeleteUserPreferenceResponse>
}

/**
 * @deprecated 改用 callBackground('LIST_PORTRAIT_UNDERSTANDING', …) 列出画像了解条目。 */
export async function listPortraitUnderstanding(): Promise<ListPortraitUnderstandingResponse> {
  return callBackground('LIST_PORTRAIT_UNDERSTANDING') as Promise<ListPortraitUnderstandingResponse>
}

/**
 * @deprecated 改用 callBackground('DELETE_PORTRAIT_UNDERSTANDING', …) 删除单条了解（soft / commit_tombstone / undo / immediate）。 */
export async function deletePortraitUnderstandingFact(payload: {
  factId: string
  mode: DeletePortraitUnderstandingMode
  restoreFact?: import('@/core/portrait/portrait-facts').PortraitFactRecord
}): Promise<DeletePortraitUnderstandingResponse> {
  return callBackground(
    'DELETE_PORTRAIT_UNDERSTANDING',
    payload
  ) as Promise<DeletePortraitUnderstandingResponse>
}

/**
 * @deprecated 改用 callBackground('CLEAR_ALL_PORTRAIT_UNDERSTANDING', …) 清除全部了解（不动亲写）。 */
export async function clearAllPortraitUnderstanding(): Promise<ClearAllPortraitUnderstandingResponse> {
  return callBackground(
    'CLEAR_ALL_PORTRAIT_UNDERSTANDING'
  ) as Promise<ClearAllPortraitUnderstandingResponse>
}

/**
 * @deprecated 改用 callBackground('PARSE_PREFERENCE_IMPORT', …) 解析偏好正文提炼芯片（模板本机 / 自由文本 AI；自动提炼须 localOnly）。 */
export async function parsePreferenceImport(payload: {
  text: string
  confirmAi?: boolean
  localOnly?: boolean
  locale?: 'en' | 'zh_CN'
}): Promise<ParsePreferenceImportResponse> {
  return callBackground(
    'PARSE_PREFERENCE_IMPORT',
    payload
  ) as Promise<ParsePreferenceImportResponse>
}

/**
 * @deprecated 改用 callBackground('OPTIMIZE_PREFERENCE_TEXT', …) 偏好正文改写（须已确认计 1 次配额）。 */
export async function optimizePreferenceText(payload: {
  text: string
  confirmAi: true
  locale?: 'en' | 'zh_CN'
}): Promise<OptimizePreferenceTextResponse> {
  return callBackground(
    'OPTIMIZE_PREFERENCE_TEXT',
    payload
  ) as Promise<OptimizePreferenceTextResponse>
}

/**
 * @deprecated 改用 callBackground('EXPORT_PERSONALIZATION', …) 导出偏好与了解（Markdown + JSON 信封）。 */
export async function exportPersonalization(payload?: {
  includeBehaviorSummaries?: boolean
}): Promise<ExportPersonalizationResponse> {
  return callBackground('EXPORT_PERSONALIZATION', payload) as Promise<ExportPersonalizationResponse>
}
