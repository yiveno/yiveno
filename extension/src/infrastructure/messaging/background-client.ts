import type {
  BackgroundMessage,
  BackgroundMessageResponse
} from '@/core/messaging/background-messages'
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
  GetExtensionCommandsMessage,
  GetExtensionCommandsResponse,
  NavigateActiveTabMessage,
  NavigateActiveTabPayload,
  NavigateActiveTabResponse,
  OpenChromeShortcutsPageMessage,
  OpenChromeShortcutsPageResponse,
  OpenRecallShellMessage,
  OpenRecallShellResponse
} from '@/core/messaging/commands-messages'
import type {
  BehaviorHistoryImportStatusResponse,
  ChromeBookmarkImportStatusResponse,
  ClearBehaviorHistoryMessage,
  ClearBehaviorHistoryResponse,
  ColdStartStatusResponse,
  EnsureChromeBookmarksImportedMessage,
  EnsureChromeBookmarksImportedResponse,
  GenerateGettingStartedClueSamplesMessage,
  GenerateGettingStartedClueSamplesResponse,
  GetBehaviorHistoryImportStatusMessage,
  GetBookmarkVaultTreeResponse,
  GetChromeBookmarkImportStatusMessage,
  GetColdStartStatusMessage,
  GetBookmarkVaultTreeMessage,
  GetBookmarkSyncStalenessMessage,
  ImportBehaviorHistoryMessage,
  ImportBehaviorHistoryResponse,
  ImportLocalMemoryMessage,
  ImportLocalMemoryResponse,
  BookmarkSyncStalenessResponse
} from '@/core/messaging/import-messages'
import type {
  ListMemoryItemsMessage,
  ListAutoExtractIndexMessage,
  SearchVaultItemsMessage,
  GetMemoryItemMessage,
  GetPagePreviewMessage,
  GetRegionPreviewMessage,
  DeleteMemoryItemMessage,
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
  StartExcerptMediaRepairMessage,
  GetExcerptMediaRepairProgressMessage,
  CancelExcerptMediaRepairMessage,
  GetMemoryMediaUsageMessage,
  KickMediaByteDownloadMessage,
  ClearPagePreviewCacheMessage,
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

/** 根据线索执行 Recall。 */
export async function recallWithClue(
  payload: RecallWithClueMessage['payload']
): Promise<RecallBackgroundResponse> {
  const message: RecallWithClueMessage = {
    scope: 'background',
    type: 'RECALL_WITH_CLUE',
    payload
  }
  return sendBackgroundMessage<RecallBackgroundResponse>(message)
}

/** 显式取消 in-flight recall（Side Panel 提交新 clue 时同步发出）。 */
export async function cancelRecall(payload: {
  source: RecallWithClueMessage['payload']['source']
  recallId: string
}): Promise<RecallCancelResponse> {
  return sendBackgroundMessage<RecallCancelResponse>({
    scope: 'background',
    type: 'RECALL_CANCEL',
    payload
  })
}

/** composer 页上下文：读取当前浏览页域名（展示用）。 */
export async function getRecallPageContext(): Promise<GetRecallPageContextResponse> {
  return sendBackgroundMessage<GetRecallPageContextResponse>({
    scope: 'background',
    type: 'GET_RECALL_PAGE_CONTEXT'
  })
}

/** composer URL 芯片：解析本机库 / 打开中 tab 的展示标题（不联网）。 */
export async function resolveClueUrlDisplay(
  payload: ResolveClueUrlDisplayPayload
): Promise<ResolveClueUrlDisplayResponse> {
  return sendBackgroundMessage<ResolveClueUrlDisplayResponse>({
    scope: 'background',
    type: 'RESOLVE_CLUE_URL_DISPLAY',
    payload
  })
}

/** 列出 MemoryItem（探活可用 limit: 1）。 */
export async function listMemoryItems(
  payload?: ListMemoryItemsMessage['payload']
): Promise<MemoryBackgroundResponse> {
  const message: ListMemoryItemsMessage = {
    scope: 'background',
    type: 'LIST_MEMORY_ITEMS',
    ...(payload === undefined ? {} : { payload })
  }
  return sendBackgroundMessage<MemoryBackgroundResponse>(message)
}

/** Vault 全局关键词检索（Omnibox 本机打分；分页切片 + 全集 total）。 */
export async function searchVaultItems(
  payload: SearchVaultItemsMessage['payload']
): Promise<MemoryBackgroundResponse> {
  const message: SearchVaultItemsMessage = {
    scope: 'background',
    type: 'SEARCH_VAULT_ITEMS',
    payload
  }
  return sendBackgroundMessage<MemoryBackgroundResponse>(message)
}

/** 保存时回响：SW 查库+解析（content 不拖 resolve-capture-echo 闭包）。 */
export async function resolveCaptureEchoViaBackground(
  payload: ResolveCaptureEchoMessage['payload']
): Promise<ResolveCaptureEchoSuccessResponse | MemoryBackgroundResponse> {
  return sendBackgroundMessage({
    scope: 'background',
    type: 'RESOLVE_CAPTURE_ECHO',
    payload
  })
}

/** 回响已展示后记 shown（返回 session 供点击配对）。 */
export async function recordCaptureEchoShownViaBackground(
  payload: CaptureEchoShownMessage['payload']
): Promise<CaptureEchoShownResponse | MemoryBackgroundResponse> {
  return sendBackgroundMessage({
    scope: 'background',
    type: 'CAPTURE_ECHO_SHOWN',
    payload
  })
}

/** 回响「展开参考」点击埋点。 */
export async function recordCaptureEchoOpenClickedViaBackground(
  payload: CaptureEchoOpenClickedMessage['payload']
): Promise<CaptureEchoOpenClickedResponse | MemoryBackgroundResponse> {
  return sendBackgroundMessage({
    scope: 'background',
    type: 'CAPTURE_ECHO_OPEN_CLICKED',
    payload
  })
}

/** 划词「用这段来找」点击埋点（仅 source；content 不拖 analytics）。 */
export async function recordSelectionFindClickedViaBackground(
  payload: SelectionFindClickedMessage['payload']
): Promise<SelectionFindClickedResponse | MemoryBackgroundResponse> {
  return sendBackgroundMessage({
    scope: 'background',
    type: 'SELECTION_FIND_CLICKED',
    payload
  })
}

/** 「已提炼」徽标轻量索引（仅 id + sourceUrl）。 */
export async function listAutoExtractIndex(): Promise<MemoryBackgroundResponse> {
  const message: ListAutoExtractIndexMessage = {
    scope: 'background',
    type: 'LIST_AUTO_EXTRACT_INDEX'
  }
  return sendBackgroundMessage<MemoryBackgroundResponse>(message)
}

/** 捕获页面选区摘录（Getting Started / 扩展页等）。 */
export async function captureTextExcerpt(
  payload: CaptureTextExcerptMessage['payload']
): Promise<MemoryBackgroundResponse> {
  const message: CaptureTextExcerptMessage = {
    scope: 'background',
    type: 'CAPTURE_TEXT_EXCERPT',
    payload
  }
  return sendBackgroundMessage<MemoryBackgroundResponse>(message)
}

/** Vault 手动录入摘录（正文 + 可选来源 + 可选附注）。 */
export async function captureManualTextExcerpt(
  payload: CaptureManualTextExcerptMessage['payload']
): Promise<MemoryBackgroundResponse> {
  const message: CaptureManualTextExcerptMessage = {
    scope: 'background',
    type: 'CAPTURE_MANUAL_TEXT_EXCERPT',
    payload
  }
  return sendBackgroundMessage<MemoryBackgroundResponse>(message)
}

/** 框选确认层：保存前裁剪预览（只回传 dataUrl，不入库）。 */
export async function captureRegionPreview(
  payload: CaptureRegionPreviewMessage['payload']
): Promise<CaptureRegionPreviewResponse> {
  const message: CaptureRegionPreviewMessage = {
    scope: 'background',
    type: 'CAPTURE_REGION_PREVIEW',
    payload
  }
  return sendBackgroundMessage<CaptureRegionPreviewResponse>(message)
}

/** 按 id 读取 MemoryItem。 */
export async function getMemoryItem(
  payload: GetMemoryItemMessage['payload']
): Promise<MemoryBackgroundResponse> {
  const message: GetMemoryItemMessage = {
    scope: 'background',
    type: 'GET_MEMORY_ITEM',
    payload
  }
  return sendBackgroundMessage<MemoryBackgroundResponse>(message)
}

/** 手动重试摘录媒体 / 点按保存 http 图（不等待抓取）。 */
export async function kickMediaByteDownload(payload?: {
  memoryItemId?: string
}): Promise<MemoryBackgroundResponse> {
  const message: KickMediaByteDownloadMessage = {
    scope: 'background',
    type: 'KICK_MEDIA_BYTE_DOWNLOAD',
    ...(payload ? { payload } : {})
  }
  return sendBackgroundMessage<MemoryBackgroundResponse>(message)
}

export async function retryExcerptMediaRef(
  payload: RetryExcerptMediaRefMessage['payload']
): Promise<MemoryBackgroundResponse> {
  const message: RetryExcerptMediaRefMessage = {
    scope: 'background',
    type: 'RETRY_EXCERPT_MEDIA_REF',
    payload
  }
  return sendBackgroundMessage<MemoryBackgroundResponse>(message)
}

/** 存量摘录媒体盘点（只读、无网络）。 */
export async function getExcerptMediaRepairInventory(
  payload?: GetExcerptMediaRepairInventoryMessage['payload']
): Promise<GetExcerptMediaRepairInventorySuccessResponse | MemoryItemErrorResponse> {
  const message: GetExcerptMediaRepairInventoryMessage = {
    scope: 'background',
    type: 'GET_EXCERPT_MEDIA_REPAIR_INVENTORY',
    ...(payload ? { payload } : {})
  }
  return sendBackgroundMessage(message)
}

/** 启动存量摘录媒体一键修复。 */
export async function startExcerptMediaRepair(): Promise<
  StartExcerptMediaRepairSuccessResponse | MemoryItemErrorResponse
> {
  const message: StartExcerptMediaRepairMessage = {
    scope: 'background',
    type: 'START_EXCERPT_MEDIA_REPAIR'
  }
  return sendBackgroundMessage(message)
}

/** 查询一键修复进度。 */
export async function getExcerptMediaRepairProgress(): Promise<
  GetExcerptMediaRepairProgressSuccessResponse | MemoryItemErrorResponse
> {
  const message: GetExcerptMediaRepairProgressMessage = {
    scope: 'background',
    type: 'GET_EXCERPT_MEDIA_REPAIR_PROGRESS'
  }
  return sendBackgroundMessage(message)
}

/** 取消一键修复。 */
export async function cancelExcerptMediaRepair(): Promise<
  CancelExcerptMediaRepairSuccessResponse | MemoryItemErrorResponse
> {
  const message: CancelExcerptMediaRepairMessage = {
    scope: 'background',
    type: 'CANCEL_EXCERPT_MEDIA_REPAIR'
  }
  return sendBackgroundMessage(message)
}

/** 本机媒体用量。 */
export async function getMemoryMediaUsage(): Promise<
  GetMemoryMediaUsageSuccessResponse | MemoryItemErrorResponse
> {
  const message: GetMemoryMediaUsageMessage = {
    scope: 'background',
    type: 'GET_MEMORY_MEDIA_USAGE'
  }
  return sendBackgroundMessage(message)
}

/** 清理可重建 page preview 缓存。 */
export async function clearPagePreviewCache(): Promise<
  ClearPagePreviewCacheSuccessResponse | MemoryItemErrorResponse
> {
  const message: ClearPagePreviewCacheMessage = {
    scope: 'background',
    type: 'CLEAR_PAGE_PREVIEW_CACHE'
  }
  return sendBackgroundMessage(message)
}

/** 软删 MemoryItem（摘录 / 书签；书签仅删 Yiveno 记忆，不动 Chrome）。 */
export async function deleteMemoryItem(
  payload: DeleteMemoryItemMessage['payload']
): Promise<MemoryBackgroundResponse> {
  const message: DeleteMemoryItemMessage = {
    scope: 'background',
    type: 'DELETE_MEMORY_ITEM',
    payload
  }
  return sendBackgroundMessage<MemoryBackgroundResponse>(message)
}

/** 更新手动摘录正式标题（titleSource=user；SW 侧 force 重排 embedding）。 */
export async function updateMemoryTitle(
  payload: UpdateMemoryTitleMessage['payload']
): Promise<MemoryBackgroundResponse> {
  const message: UpdateMemoryTitleMessage = {
    scope: 'background',
    type: 'UPDATE_MEMORY_TITLE',
    payload
  }
  return sendBackgroundMessage<MemoryBackgroundResponse>(message)
}

/** 手动摘录弹窗轻量命题标题（SW → Worker enrichment/title）。 */
export async function completeManualExcerptTitle(
  payload: CompleteManualExcerptTitleMessage['payload']
): Promise<MemoryBackgroundResponse> {
  const message: CompleteManualExcerptTitleMessage = {
    scope: 'background',
    type: 'COMPLETE_MANUAL_EXCERPT_TITLE',
    payload
  }
  return sendBackgroundMessage<MemoryBackgroundResponse>(message)
}

/** 列出条目附注时间轴存活节点。 */
export async function listNoteEntries(
  payload: import('@/core/messaging/memory-messages').ListNoteEntriesMessage['payload']
): Promise<MemoryBackgroundResponse> {
  return sendBackgroundMessage<MemoryBackgroundResponse>({
    scope: 'background',
    type: 'LIST_NOTE_ENTRIES',
    payload
  })
}

/** 追加附注时间轴节点。 */
export async function addNoteEntry(
  payload: import('@/core/messaging/memory-messages').AddNoteEntryMessage['payload']
): Promise<MemoryBackgroundResponse> {
  return sendBackgroundMessage<MemoryBackgroundResponse>({
    scope: 'background',
    type: 'ADD_NOTE_ENTRY',
    payload
  })
}

/** 编辑附注时间轴节点正文。 */
export async function updateNoteEntry(
  payload: import('@/core/messaging/memory-messages').UpdateNoteEntryMessage['payload']
): Promise<MemoryBackgroundResponse> {
  return sendBackgroundMessage<MemoryBackgroundResponse>({
    scope: 'background',
    type: 'UPDATE_NOTE_ENTRY',
    payload
  })
}

/** 删除附注时间轴节点（墓碑）。 */
export async function deleteNoteEntry(
  payload: import('@/core/messaging/memory-messages').DeleteNoteEntryMessage['payload']
): Promise<MemoryBackgroundResponse> {
  return sendBackgroundMessage<MemoryBackgroundResponse>({
    scope: 'background',
    type: 'DELETE_NOTE_ENTRY',
    payload
  })
}

/** 记录 MemoryItem 打开（openCount / lastOpenedAt）。 */
export async function recordMemoryOpen(
  payload: RecordMemoryOpenMessage['payload']
): Promise<MemoryBackgroundResponse> {
  const message: RecordMemoryOpenMessage = {
    scope: 'background',
    type: 'RECORD_MEMORY_OPEN',
    payload
  }
  return sendBackgroundMessage<MemoryBackgroundResponse>(message)
}

/** 记录否定反馈（dismissCount）。 */
export async function recordRecallDismiss(
  payload: RecordRecallDismissMessage['payload']
): Promise<MemoryBackgroundResponse> {
  const message: RecordRecallDismissMessage = {
    scope: 'background',
    type: 'RECORD_RECALL_DISMISS',
    payload
  }
  return sendBackgroundMessage<MemoryBackgroundResponse>(message)
}

/** 打开确认 → B 层画像晋升。 */
export async function portraitPromoteOnConfirm(
  payload: PortraitPromoteOnConfirmMessage['payload']
): Promise<PortraitMutationResponse> {
  return sendBackgroundMessage({
    scope: 'background',
    type: 'PORTRAIT_PROMOTE_ON_CONFIRM',
    payload
  })
}

/** dismiss → B 层画像矛盾。 */
export async function portraitRefuteOnDismiss(
  payload: PortraitRefuteOnDismissMessage['payload']
): Promise<PortraitMutationResponse> {
  return sendBackgroundMessage({
    scope: 'background',
    type: 'PORTRAIT_REFUTE_ON_DISMISS',
    payload
  })
}

/** 批准推断画像事实。 */
export async function portraitApproveFact(factId: string): Promise<PortraitMutationResponse> {
  return sendBackgroundMessage({
    scope: 'background',
    type: 'PORTRAIT_APPROVE_FACT',
    payload: { factId }
  })
}

/** 忽略推断画像事实。 */
export async function portraitDeclineFact(factId: string): Promise<PortraitMutationResponse> {
  return sendBackgroundMessage({
    scope: 'background',
    type: 'PORTRAIT_DECLINE_FACT',
    payload: { factId }
  })
}

/** 画像常驻入口：本机直达摘要，不经意图解析。 */
export async function getPortraitSummary(): Promise<GetPortraitSummaryResponse> {
  return sendBackgroundMessage({
    scope: 'background',
    type: 'GET_PORTRAIT_SUMMARY'
  })
}

/** 画像待确认项语义聚类（SW 执行 application 层）。 */
export async function generatePortraitClustersViaBackground(
  payload: GeneratePortraitClustersMessage['payload']
): Promise<GeneratePortraitClustersResponse> {
  return sendBackgroundMessage({
    scope: 'background',
    type: 'GENERATE_PORTRAIT_CLUSTERS',
    payload
  })
}

/** 画像总述叙事（SW 执行 application 层）。 */
export async function generatePortraitNarrativeViaBackground(
  payload: GeneratePortraitNarrativeMessage['payload']
): Promise<GeneratePortraitNarrativeResponse> {
  return sendBackgroundMessage({
    scope: 'background',
    type: 'GENERATE_PORTRAIT_NARRATIVE',
    payload
  })
}

/** 记录 settled 正例（settledCount · §7.2）。 */
export async function recordRecallSettle(
  payload: RecordRecallSettleMessage['payload']
): Promise<MemoryBackgroundResponse> {
  const message: RecordRecallSettleMessage = {
    scope: 'background',
    type: 'RECORD_RECALL_SETTLE',
    payload
  }
  return sendBackgroundMessage<MemoryBackgroundResponse>(message)
}

/** 多选导出 detail export（§5.10.4；≥1 条）。 */
export async function exportDetailExport(
  payload: ExportDetailExportMessage['payload']
): Promise<MemoryBackgroundResponse> {
  const message: ExportDetailExportMessage = {
    scope: 'background',
    type: 'EXPORT_DETAIL_EXPORT',
    payload
  }
  return sendBackgroundMessage<MemoryBackgroundResponse>(message)
}

/** 悬停浮层：取本机页面预览（回传 data URL；消息通道 JSON 序列化）。 */
export async function getPagePreview(
  payload: GetPagePreviewMessage['payload']
): Promise<MemoryBackgroundResponse> {
  const message: GetPagePreviewMessage = {
    scope: 'background',
    type: 'GET_PAGE_PREVIEW',
    payload
  }
  return sendBackgroundMessage<MemoryBackgroundResponse>(message)
}

/** Vault 悬浮详情：按 memoryItemId 取本机框选裁剪 JPEG（回传 data URL）。 */
export async function getRegionPreview(
  payload: GetRegionPreviewMessage['payload']
): Promise<MemoryBackgroundResponse> {
  const message: GetRegionPreviewMessage = {
    scope: 'background',
    type: 'GET_REGION_PREVIEW',
    payload
  }
  return sendBackgroundMessage<MemoryBackgroundResponse>(message)
}

/** 查询 Chrome 书签同步首次全量进度（消息 type 字面见 import-messages 保留理由）。 */
export async function fetchChromeBookmarkImportStatus(): Promise<ChromeBookmarkImportStatusResponse> {
  const message: GetChromeBookmarkImportStatusMessage = {
    scope: 'background',
    type: 'GET_CHROME_BOOKMARK_IMPORT_STATUS'
  }
  return sendBackgroundMessage<ChromeBookmarkImportStatusResponse>(message)
}

/** Vault 重试 / 内部 ensure：续跑书签首次全量（非用户面「重新导入」按钮）。 */
export async function ensureChromeBookmarksImportedMessage(): Promise<EnsureChromeBookmarksImportedResponse> {
  const message: EnsureChromeBookmarksImportedMessage = {
    scope: 'background',
    type: 'ENSURE_CHROME_BOOKMARKS_IMPORTED'
  }
  return sendBackgroundMessage<EnsureChromeBookmarksImportedResponse>(message)
}

/** 查询浏览习惯开关态与读取进度。 */
export async function fetchBehaviorHistoryImportStatus(): Promise<BehaviorHistoryImportStatusResponse> {
  const message: GetBehaviorHistoryImportStatusMessage = {
    scope: 'background',
    type: 'GET_BEHAVIOR_HISTORY_IMPORT_STATUS'
  }
  return sendBackgroundMessage<BehaviorHistoryImportStatusResponse>(message)
}

/** Settings：触发浏览习惯读取（权限须已在页面手势内 request）。 */
export async function importBehaviorHistoryMessage(): Promise<ImportBehaviorHistoryResponse> {
  const message: ImportBehaviorHistoryMessage = {
    scope: 'background',
    type: 'IMPORT_BEHAVIOR_HISTORY'
  }
  return sendBackgroundMessage<ImportBehaviorHistoryResponse>(message)
}

/** Settings：清除当前 owner 行为数据。 */
export async function clearBehaviorHistoryMessage(): Promise<ClearBehaviorHistoryResponse> {
  const message: ClearBehaviorHistoryMessage = {
    scope: 'background',
    type: 'CLEAR_BEHAVIOR_HISTORY'
  }
  return sendBackgroundMessage<ClearBehaviorHistoryResponse>(message)
}

/** 同步关时未进库的 Chrome 书签叶子数（只读；面板打开探针一次）。 */
export async function fetchBookmarkSyncStaleness(): Promise<BookmarkSyncStalenessResponse> {
  const message: GetBookmarkSyncStalenessMessage = {
    scope: 'background',
    type: 'GET_BOOKMARK_SYNC_STALENESS'
  }
  return sendBackgroundMessage<BookmarkSyncStalenessResponse>(message)
}

/** 恢复本地 Backup JSON（含 L3）。 */
export async function importLocalMemory(
  payload: ImportLocalMemoryMessage['payload']
): Promise<ImportLocalMemoryResponse> {
  const message: ImportLocalMemoryMessage = {
    scope: 'background',
    type: 'IMPORT_LOCAL_MEMORY',
    payload
  }
  return sendBackgroundMessage<ImportLocalMemoryResponse>(message)
}

/** 查询冷启动三阶段门禁进度。 */
export async function fetchColdStartStatus(): Promise<ColdStartStatusResponse> {
  const message: GetColdStartStatusMessage = {
    scope: 'background',
    type: 'GET_COLD_START_STATUS'
  }
  return sendBackgroundMessage<ColdStartStatusResponse>(message)
}

/** Getting Started：生成示意 clue（LLM 一次 4 条；失败回退模板）。 */
export async function generateGettingStartedClueSamplesMessage(options?: {
  fallbackClue?: string
}): Promise<GenerateGettingStartedClueSamplesResponse> {
  const message: GenerateGettingStartedClueSamplesMessage = {
    scope: 'background',
    type: 'GENERATE_GETTING_STARTED_CLUE_SAMPLES',
    ...(options?.fallbackClue ? { payload: { fallbackClue: options.fallbackClue } } : {})
  }
  return sendBackgroundMessage<GenerateGettingStartedClueSamplesResponse>(message)
}

/** 读取金库书签目录树（Chrome 结构 + Memory 对齐）。 */
export async function fetchBookmarkVaultTree(options?: {
  clientHash?: string | undefined
}): Promise<GetBookmarkVaultTreeResponse> {
  const message: GetBookmarkVaultTreeMessage = {
    scope: 'background',
    type: 'GET_BOOKMARK_VAULT_TREE',
    ...(options?.clientHash ? { payload: { clientHash: options.clientHash } } : {})
  }
  return sendBackgroundMessage<GetBookmarkVaultTreeResponse>(message)
}

/** 读取扩展命令与当前快捷键。 */
export async function fetchExtensionCommands(): Promise<GetExtensionCommandsResponse> {
  const message: GetExtensionCommandsMessage = {
    scope: 'background',
    type: 'GET_EXTENSION_COMMANDS'
  }
  return sendBackgroundMessage<GetExtensionCommandsResponse>(message)
}

/** 打开 Chrome 原生快捷键设置页。 */
export async function openChromeShortcutsPage(): Promise<OpenChromeShortcutsPageResponse> {
  const message: OpenChromeShortcutsPageMessage = {
    scope: 'background',
    type: 'OPEN_CHROME_SHORTCUTS_PAGE'
  }
  return sendBackgroundMessage<OpenChromeShortcutsPageResponse>(message)
}

/**
 * 打开 Recall Side Panel（划词等 content script → SW；扩展页应本页直调 sidePanel.open）。
 * 划选预填：传 `clue` + `autoSubmit:false`，由 SW 先开火开壳再写 session（勿在 content 先 await storage）。
 */
export async function openRecallShell(options?: {
  clue?: string
  autoSubmit?: boolean
}): Promise<OpenRecallShellResponse> {
  const clue = options?.clue?.trim()
  const message: OpenRecallShellMessage = {
    scope: 'background',
    type: 'OPEN_RECALL_SHELL',
    ...(clue
      ? {
          payload: {
            clue,
            ...(options?.autoSubmit === false ? { autoSubmit: false } : {})
          }
        }
      : {})
  }
  return sendBackgroundMessage<OpenRecallShellResponse>(message)
}

/** 在活动标签（或新标签）打开 URL；Side Panel 结果卡默认复用当前页。 */
export async function navigateActiveTab(
  payload: NavigateActiveTabPayload
): Promise<NavigateActiveTabResponse> {
  const message: NavigateActiveTabMessage = {
    scope: 'background',
    type: 'NAVIGATE_ACTIVE_TAB',
    payload
  }
  return sendBackgroundMessage<NavigateActiveTabResponse>(message)
}

/** 读取用户设置。 */
export async function fetchUserSettings(): Promise<GetUserSettingsResponse> {
  return sendBackgroundMessage<GetUserSettingsResponse>({
    scope: 'background',
    type: 'GET_USER_SETTINGS'
  })
}

/** 读取托管 Clue LLM 配额（登录或安装级试用令牌；可选 force）。 */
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
  return sendBackgroundMessage<GetAiHostedQuotaResponse>({
    scope: 'background',
    type: 'GET_AI_HOSTED_QUOTA',
    ...(options?.refresh || options?.forceReason
      ? {
          payload: {
            ...(options.refresh ? { refresh: true } : {}),
            ...(options.forceReason ? { forceReason: options.forceReason } : {})
          }
        }
      : {})
  })
}

/** 更新用户设置。 */
export async function updateUserSettings(
  payload: UpdateUserSettingsMessage['payload']
): Promise<UpdateUserSettingsResponse> {
  return sendBackgroundMessage<UpdateUserSettingsResponse>({
    scope: 'background',
    type: 'UPDATE_USER_SETTINGS',
    payload
  })
}

/** 读取登录态与同步偏好。 */
export async function fetchAuthState(): Promise<GetAuthStateResponse> {
  return sendBackgroundMessage<GetAuthStateResponse>({
    scope: 'background',
    type: 'GET_AUTH_STATE'
  })
}

/** Side Panel：准备阶段补触发试用令牌（fire-and-forget）。 */
export async function ensureTrialTokenBackground(): Promise<
  { ok: true } | { ok: false; errorCode?: string; error?: string }
> {
  return sendBackgroundMessage({
    scope: 'background',
    type: 'ENSURE_TRIAL_TOKEN_BACKGROUND'
  })
}

/** OAuth 登录（打开官网登录页；session 由官网回传）。 */
export async function authSignIn(): Promise<AuthSignInResponse> {
  return sendBackgroundMessage<AuthSignInResponse>({
    scope: 'background',
    type: 'AUTH_SIGN_IN'
  })
}

/** 退出登录（须指定对本机该账号 Memory 的处理策略）。 */
export async function authSignOut(
  mode: AuthSignOutMode,
  options?: { deleteLocalExcerpts?: boolean }
): Promise<AuthSignOutResponse> {
  return sendBackgroundMessage<AuthSignOutResponse>({
    scope: 'background',
    type: 'AUTH_SIGN_OUT',
    payload: {
      mode,
      ...(options?.deleteLocalExcerpts === true ? { deleteLocalExcerpts: true } : {})
    }
  })
}

/** 读取本机/云端同步状态。`includeRemote: false` 仅本机计数零网络。 */
export async function fetchSyncStatus(options?: {
  includeRemote?: boolean
}): Promise<GetSyncStatusResponse> {
  return sendBackgroundMessage<GetSyncStatusResponse>({
    scope: 'background',
    type: 'GET_SYNC_STATUS',
    ...(options?.includeRemote === false ? { payload: { includeRemote: false } } : {})
  })
}

/** 登录迁移门闸状态（ADR-018）。 */
export async function fetchLoginMigrationStatus(): Promise<GetLoginMigrationStatusResponse> {
  return sendBackgroundMessage<GetLoginMigrationStatusResponse>({
    scope: 'background',
    type: 'GET_LOGIN_MIGRATION_STATUS'
  })
}

/** 执行登录迁移：Import / Export / Delete。 */
export async function resolveLoginMigration(
  action: LoginMigrationAction
): Promise<ResolveLoginMigrationResponse> {
  return sendBackgroundMessage<ResolveLoginMigrationResponse>({
    scope: 'background',
    type: 'RESOLVE_LOGIN_MIGRATION',
    payload: { action }
  })
}

/** 开关云同步。 */
export async function setSyncEnabled(enabled: boolean): Promise<SetSyncEnabledResponse> {
  return sendBackgroundMessage<SetSyncEnabledResponse>({
    scope: 'background',
    type: 'SET_SYNC_ENABLED',
    payload: { enabled }
  })
}

/** 同步只读 MCP 开关到 Worker（未登录时仅本机生效）。 */
export async function setMcpReadOnly(enabled: boolean): Promise<SetMcpReadOnlyResponse> {
  return sendBackgroundMessage<SetMcpReadOnlyResponse>({
    scope: 'background',
    type: 'SET_MCP_READ_ONLY',
    payload: { enabled }
  })
}

/** 立即跑一轮增量云同步（与定时闹钟同路径）。 */
export async function runIncrementalMemorySync(options?: {
  flushMediaUploadForSignOut?: boolean
}): Promise<RunIncrementalMemorySyncResponse> {
  return sendBackgroundMessage<RunIncrementalMemorySyncResponse>({
    scope: 'background',
    type: 'RUN_INCREMENTAL_MEMORY_SYNC',
    payload: {
      userInitiated: true,
      ...(options?.flushMediaUploadForSignOut === true ? { flushMediaUploadForSignOut: true } : {})
    }
  })
}

/** 确认当前版本隐私说明。 */
export async function ackPrivacyNotice(): Promise<AckPrivacyNoticeResponse> {
  return sendBackgroundMessage<AckPrivacyNoticeResponse>({
    scope: 'background',
    type: 'ACK_PRIVACY_NOTICE'
  })
}

/** 删除云端全部记忆（默认不动本机）。 */
export async function deleteCloudMemory(): Promise<DeleteCloudMemoryResponse> {
  return sendBackgroundMessage<DeleteCloudMemoryResponse>({
    scope: 'background',
    type: 'DELETE_CLOUD_MEMORY'
  })
}

/** 删除账号（云端 + Auth + 本机当前账号桶 + 退登）。 */
export async function deleteAccount(): Promise<DeleteAccountResponse> {
  return sendBackgroundMessage<DeleteAccountResponse>({
    scope: 'background',
    type: 'DELETE_ACCOUNT'
  })
}

/** 清除当前 owner 本机全部记忆（不动 Chrome 原生书签）。 */
export async function clearLocalMemory(): Promise<ClearLocalMemoryResponse> {
  return sendBackgroundMessage<ClearLocalMemoryResponse>({
    scope: 'background',
    type: 'CLEAR_LOCAL_MEMORY'
  })
}

/** 仅清除本机 Recall 适应信号（Outcome 对 + TTE 环；不删库）。 */
export async function clearLocalRecallAdaptation(): Promise<ClearLocalRecallAdaptationResponse> {
  return sendBackgroundMessage<ClearLocalRecallAdaptationResponse>({
    scope: 'background',
    type: 'CLEAR_LOCAL_RECALL_ADAPTATION'
  })
}

/** 暗线：读取学习记录草图 + 贡献状态（Settings privacy）。 */
export async function fetchDualThreadLearningStatus(): Promise<GetDualThreadLearningStatusResponse> {
  return sendBackgroundMessage<GetDualThreadLearningStatusResponse>({
    scope: 'background',
    type: 'GET_DUAL_THREAD_LEARNING_STATUS'
  })
}

/** 暗线：删除已贡献的匿名汇总。 */
export async function deleteDualThreadContributedSketches(): Promise<DeleteDualThreadContributedSketchesResponse> {
  return sendBackgroundMessage<DeleteDualThreadContributedSketchesResponse>({
    scope: 'background',
    type: 'DELETE_DUAL_THREAD_CONTRIBUTED_SKETCHES'
  })
}

/** 暗线：按门禁尝试上传匿名汇总（启动 / Side Panel；失败静默）。 */
export async function maybeUploadDualThreadSketch(): Promise<MaybeUploadDualThreadSketchResponse> {
  return sendBackgroundMessage<MaybeUploadDualThreadSketchResponse>({
    scope: 'background',
    type: 'MAYBE_UPLOAD_DUAL_THREAD_SKETCH'
  })
}

/** Dreaming 每日回顾（楔子 #1 · 只读；日期由 SW 按本地时区算）。 */
export async function fetchDailyReview(): Promise<GetDailyReviewResponse> {
  return sendBackgroundMessage<GetDailyReviewResponse>({
    scope: 'background',
    type: 'GET_DAILY_REVIEW'
  })
}

/** 读取本机订阅快照（可选强制刷新 / 对账）。 */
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
  return sendBackgroundMessage<GetSubscriptionStatusResponse>({
    scope: 'background',
    type: 'GET_SUBSCRIPTION_STATUS',
    ...(options?.refresh || options?.forceReason || options?.reconcile
      ? {
          payload: {
            ...(options.refresh ? { refresh: true } : {}),
            ...(options.forceReason ? { forceReason: options.forceReason } : {}),
            ...(options.reconcile ? { reconcile: true } : {})
          }
        }
      : {})
  })
}

/** 拉取账号称呼（远端优先）。 */
export async function fetchPreferredName(): Promise<GetPreferredNameResponse> {
  return sendBackgroundMessage<GetPreferredNameResponse>({
    scope: 'background',
    type: 'GET_PREFERRED_NAME'
  })
}

/** 更新账号称呼（空白=清空）。 */
export async function updatePreferredName(payload: {
  preferredName: string
}): Promise<UpdatePreferredNameResponse> {
  return sendBackgroundMessage<UpdatePreferredNameResponse>({
    scope: 'background',
    type: 'UPDATE_PREFERRED_NAME',
    payload
  })
}

/** 列出本账号设备（正式登录）。 */
export async function listAccountDevices(): Promise<ListAccountDevicesResponse> {
  return sendBackgroundMessage<ListAccountDevicesResponse>({
    scope: 'background',
    type: 'LIST_ACCOUNT_DEVICES'
  })
}

/** 改设备显示名。 */
export async function renameAccountDevice(payload: {
  deviceId: string
  name: string
}): Promise<RenameAccountDeviceResponse> {
  return sendBackgroundMessage<RenameAccountDeviceResponse>({
    scope: 'background',
    type: 'RENAME_ACCOUNT_DEVICE',
    payload
  })
}

/** 撤销其它设备。 */
export async function revokeAccountDevice(payload: {
  deviceId: string
}): Promise<RevokeAccountDeviceResponse> {
  return sendBackgroundMessage<RevokeAccountDeviceResponse>({
    scope: 'background',
    type: 'REVOKE_ACCOUNT_DEVICE',
    payload
  })
}

/** 打开 Dodo Customer Portal（SW 取链接并新开标签）。 */
export async function createBillingPortalSession(): Promise<CreateBillingPortalSessionResponse> {
  return sendBackgroundMessage<CreateBillingPortalSessionResponse>({
    scope: 'background',
    type: 'CREATE_BILLING_PORTAL_SESSION'
  })
}

/** 列出亲写偏好段。 */
export async function listUserPreferences(): Promise<ListUserPreferencesResponse> {
  return sendBackgroundMessage<ListUserPreferencesResponse>({
    scope: 'background',
    type: 'LIST_USER_PREFERENCES'
  })
}

/** 新建亲写偏好段（可选芯片）。 */
export async function createUserPreference(payload: {
  text: string
  chips?: string[]
}): Promise<CreateUserPreferenceResponse> {
  return sendBackgroundMessage<CreateUserPreferenceResponse>({
    scope: 'background',
    type: 'CREATE_USER_PREFERENCE',
    payload
  })
}

/** 更新亲写偏好原文（可选芯片：自动提炼写入）。 */
export async function updateUserPreference(payload: {
  id: string
  text: string
  chips?: string[]
}): Promise<UpdateUserPreferenceResponse> {
  return sendBackgroundMessage<UpdateUserPreferenceResponse>({
    scope: 'background',
    type: 'UPDATE_USER_PREFERENCE',
    payload
  })
}

/** 删除亲写偏好段。 */
export async function deleteUserPreference(payload: {
  id: string
  alsoDeleteChips?: boolean
}): Promise<DeleteUserPreferenceResponse> {
  return sendBackgroundMessage<DeleteUserPreferenceResponse>({
    scope: 'background',
    type: 'DELETE_USER_PREFERENCE',
    payload
  })
}

/** 列出画像了解条目。 */
export async function listPortraitUnderstanding(): Promise<ListPortraitUnderstandingResponse> {
  return sendBackgroundMessage<ListPortraitUnderstandingResponse>({
    scope: 'background',
    type: 'LIST_PORTRAIT_UNDERSTANDING'
  })
}

/** 删除单条了解（soft / commit_tombstone / undo / immediate）。 */
export async function deletePortraitUnderstandingFact(payload: {
  factId: string
  mode: DeletePortraitUnderstandingMode
  restoreFact?: import('@/core/portrait/portrait-facts').PortraitFactRecord
}): Promise<DeletePortraitUnderstandingResponse> {
  return sendBackgroundMessage<DeletePortraitUnderstandingResponse>({
    scope: 'background',
    type: 'DELETE_PORTRAIT_UNDERSTANDING',
    payload
  })
}

/** 清除全部了解（不动亲写）。 */
export async function clearAllPortraitUnderstanding(): Promise<ClearAllPortraitUnderstandingResponse> {
  return sendBackgroundMessage<ClearAllPortraitUnderstandingResponse>({
    scope: 'background',
    type: 'CLEAR_ALL_PORTRAIT_UNDERSTANDING'
  })
}

/** 解析偏好正文提炼芯片（模板本机 / 自由文本 AI；自动提炼须 localOnly）。 */
export async function parsePreferenceImport(payload: {
  text: string
  confirmAi?: boolean
  localOnly?: boolean
  locale?: 'en' | 'zh_CN'
}): Promise<ParsePreferenceImportResponse> {
  return sendBackgroundMessage<ParsePreferenceImportResponse>({
    scope: 'background',
    type: 'PARSE_PREFERENCE_IMPORT',
    payload
  })
}

/** 偏好正文改写（须已确认计 1 次配额）。 */
export async function optimizePreferenceText(payload: {
  text: string
  confirmAi: true
  locale?: 'en' | 'zh_CN'
}): Promise<OptimizePreferenceTextResponse> {
  return sendBackgroundMessage<OptimizePreferenceTextResponse>({
    scope: 'background',
    type: 'OPTIMIZE_PREFERENCE_TEXT',
    payload
  })
}

/** 导出偏好与了解（Markdown + JSON 信封）。 */
export async function exportPersonalization(payload?: {
  includeBehaviorSummaries?: boolean
}): Promise<ExportPersonalizationResponse> {
  return sendBackgroundMessage<ExportPersonalizationResponse>({
    scope: 'background',
    type: 'EXPORT_PERSONALIZATION',
    ...(payload ? { payload } : {})
  })
}
