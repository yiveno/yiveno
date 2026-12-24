import { computed, nextTick, onMounted, onUnmounted, ref, useId, watch } from 'vue'
import {
  formatExtensionCommandShortcut,
  getExtensionCommandDisplayTitle
} from '@/core/commands/command-display'
import { EXTENSION_COMMAND_IDS, OPEN_RECALL_ACTION_COMMAND } from '@/core/commands/command-ids'
import type { ExtensionCommandInfo } from '@/core/messaging/commands-messages'
import type { AccountDeviceListItem } from '@/core/messaging/account-sync-messages'
import type { UiLocalePreference } from '@/core/i18n/ui-locale'
import type { AccentPreference } from '@/core/settings/accent-preference'
import type { ColorModePreference } from '@/core/settings/color-mode'
import { applyAccentPreferenceToDocument } from '@/ui/color-mode/apply-accent-preference'
import { applyColorModePreferenceToDocument } from '@/ui/color-mode/apply-color-scheme'
import { runColorSchemeViewTransition } from '@/ui/color-mode/theme-view-transition'
import { resolveScrollBehavior } from '@/ui/prefers-reduced-motion'
import { resolveAccountIdentityState } from '@/core/identity/account-identity-state'
import {
  isSubscriptionSnapshotFresh,
  type SubscriptionSnapshot
} from '@/core/identity/subscription-snapshot'
import {
  DEFAULT_SETTINGS_SECTION,
  parseSettingsSectionFromLocationSearch,
  resolveSettingsSectionTab,
  SETTINGS_HASH_ACCOUNT_DEVICES,
  SETTINGS_HASH_BEHAVIOR_IMPORT,
  SETTINGS_HASH_CHROME_BOOKMARK_SYNC,
  SETTINGS_SECTION_TABS,
  type SettingsSectionId
} from '@/core/settings/settings-sections'
import {
  DEFAULT_SELECTION_TOOLBAR_ACTIONS,
  deriveSelectionToolbarEnabled,
  reorderSelectionToolbarActions,
  sanitizeSelectionToolbarActions,
  setSelectionToolbarActionVisible,
  type SelectionToolbarActionConfig,
  type SelectionToolbarActionId
} from '@/core/settings/selection-toolbar-actions'
import { logger } from '@/infrastructure/logging/logger'
import {
  ackPrivacyNotice,
  authSignIn,
  authSignOut,
  clearLocalMemory,
  clearLocalRecallAdaptation,
  deleteAccount,
  deleteCloudMemory,
  clearBehaviorHistoryMessage,
  fetchBehaviorHistoryImportStatus,
  importBehaviorHistoryMessage,
  fetchAuthState,
  fetchChromeBookmarkImportStatus,
  fetchExtensionCommands,
  fetchSubscriptionStatus,
  fetchSyncStatus,
  fetchUserSettings,
  updatePreferredName,
  listMemoryItems,
  listAccountDevices,
  renameAccountDevice,
  revokeAccountDevice,
  createBillingPortalSession,
  openChromeShortcutsPage,
  fetchAiHostedQuota,
  fetchDualThreadLearningStatus,
  deleteDualThreadContributedSketches,
  setSyncEnabled,
  setMcpReadOnly,
  runIncrementalMemorySync,
  updateUserSettings,
  importLocalMemory,
  getMemoryMediaUsage,
  clearPagePreviewCache
} from '@/infrastructure/messaging/background-client'
import { normalizePreferredName, PREFERRED_NAME_MAX_LENGTH } from '@/core/identity/preferred-name'
import { fetchPreferredNameWithGenerationRetry } from '@/infrastructure/messaging/preferred-name-generation-retry'
import { assembleCurrentOwnerLocalMemoryBackup } from '@/application/capture/assemble-local-memory-export'
import {
  assembleSignOutPreservationZip,
  signOutPreservationZipFilename
} from '@/application/capture/assemble-sign-out-preservation-export'
import { LocalMemoryImportError } from '@/application/capture/import-local-memory-service'
import { importSignOutPreservationZip } from '@/application/capture/import-sign-out-preservation-zip'
import type { DualThreadAggregateSketch } from '@/core/recall/dual-thread/dual-thread-aggregate'
import {
  hasAnyFailureStageCounts,
  resolveDualThreadContributeBlockReason,
  resolveDualThreadContributionDisplay,
  type DualThreadContributeBlockReason,
  type DualThreadSketchUploadState
} from '@/core/recall/dual-thread/dual-thread-consent'
import {
  BEHAVIOR_HISTORY_IMPORT_STORAGE_KEY,
  type BehaviorHistoryImportState
} from '@/core/behavior/behavior-history-import-state'
import {
  CHROME_BOOKMARK_IMPORT_STORAGE_KEY,
  type ChromeBookmarkImportState
} from '@/core/memory/chrome-bookmark-import-state'
import type { ImportErrorCode } from '@/core/messaging/import-messages'
import { watchAuthSessionStorage } from '@/infrastructure/auth/watch-auth-session-storage'
import { watchPreferredNameStorage } from '@/infrastructure/data-service/watch-preferred-name-storage'
import { clearUnderstandingLayoutHint } from '@/pages/settings/personalization-understanding-layout-hint'
import { getDeviceSession } from '@/infrastructure/identity/device-session-service'
import { getPrivacyPrefs } from '@/infrastructure/identity/privacy-prefs-service'
import type {
  AccountContextData,
  AccountContextSubscription,
  PreferredNameSnapshot
} from '@/core/data-service/account-context'
import {
  readPageSnapshotEnvelope,
  resolvePageScopeKeyFromLocal
} from '@/infrastructure/data-service/page-snapshot-reader'
import { getSyncPrefs } from '@/infrastructure/identity/sync-prefs-service'
import {
  getSyncRuntime,
  watchSyncRuntimeStorage
} from '@/infrastructure/identity/sync-runtime-service'
import { hasAckedBaseSyncPrivacy, hasAckedImageSyncPrivacy } from '@/core/identity/privacy-prefs'
import { SYNC_RUNTIME_STALE_RUNNING_MS, type SyncRuntime } from '@/core/identity/sync-runtime'
import {
  advanceSyncProgressCountedLatch,
  isSyncIconSpinning,
  isSyncRuntimeRunningFresh,
  resolveSyncProgressPresentation,
  resolveSyncStatusView,
  type SyncProgressCountedLatch
} from '@/core/identity/sync-status-view'
import { formatLocalizedDateTime } from '@/infrastructure/i18n/format-vault-saved-at'
import { getTrialTokenSession } from '@/infrastructure/identity/trial-token-session-service'
import { parseUserSettings, USER_SETTINGS_STORAGE_KEY } from '@/core/settings/user-settings'
import { getUserSettings } from '@/infrastructure/settings/user-settings-service'
import { useLoginMigrationDialog } from '@/pages/shared/use-login-migration-dialog'
import {
  formatAccountDevicesError,
  tAccountSyncError,
  tChromeBookmarkImportError,
  tCommandsError,
  tImportError,
  tLocalMemoryImportError,
  tSettingsError
} from '@/infrastructure/i18n/background-error'
import { resolveBehaviorHistoryStatusView } from '@/pages/settings/behavior-history-status-copy'
import { resolveChromeBookmarkImportStatusView } from '@/pages/settings/chrome-bookmark-import-status-copy'
import {
  resolveChromeBookmarkImportProgressValue,
  shouldShowBehaviorImportProgress
} from '@/pages/settings/settings-long-running-progress'
import {
  resolveSignOutDialogBranch,
  type SignOutDialogBranch
} from '@/pages/settings/resolve-sign-out-dialog-branch'
import { t } from '@/infrastructure/i18n/t'
import { readBrowserOnline } from '@/infrastructure/browser/browser-online'
import {
  downloadLocalMemoryBackup,
  localMemoryBackupFilename
} from '@/infrastructure/browser/download-local-memory-envelope'
import {
  acquireSaveFilePickerHandle,
  triggerBinaryDownload,
  writeBytesToSaveFileHandle
} from '@/infrastructure/browser/save-binary-file'
import { getWebsiteBaseUrl } from '@/infrastructure/browser/website-page'
import { readContentExtractOwnerScanStatus } from '@/infrastructure/storage/content-extract-owner-scan-status-storage'
import { useAppToast } from '@/ui/use-app-toast'
import {
  readSettingsSectionFromLocation,
  resolveSettingsHistoryWriteMode,
  writeSettingsSectionToHistory
} from '@/pages/settings/settings-page-url-sync'
import { AUTH_REVALIDATE_MIN_INTERVAL_MS } from '@/infrastructure/auth/auth-validation-timestamp'
import { isSubscriptionSnapshotSoftFresh } from '@/core/identity/subscription-snapshot'
import {
  isSoftFreshWindowExpired,
  resolveWebsiteReturnSubscriptionRefresh,
  shouldRefreshExtensionCommandsOnVisibility,
  shouldRefreshSyncContextOnVisibility,
  shouldSkipVisibilitySyncRetry,
  type AwaitingWebsiteReturnKind
} from '@/pages/settings/settings-visibility-refresh'

import {
  sectionNeedsAccountDevices,
  sectionNeedsAuthContext,
  sectionNeedsCommands
} from '@/pages/settings/settings-section-load-gate'
import { planSettingsSectionDataLoad } from '@/pages/settings/settings-section-data-plan'
import { resolveSyncRemoteApply } from '@/pages/settings/settings-sync-status-apply'
import { MEMORY_VAULT_REVISION_LOCAL_KEY } from '@/infrastructure/storage/memory-vault-revision-key'

/** 账号区 Pro 提示：订阅快照已知且已登录非 Pro 才渲染（避免默认 Free 闪现）。 */
export function shouldShowAccountSyncProHint(input: {
  subscriptionKnown: boolean
  signedIn: boolean
  subscriptionIsPro: boolean
}): boolean {
  return input.subscriptionKnown && input.signedIn && !input.subscriptionIsPro
}

/** 账号区同步计数/状态行：sync 状态已知才渲染真实值（避免 0/0 /「未开启」假值）。 */
export function shouldShowAccountSyncFacts(input: { syncStatusKnown: boolean }): boolean {
  return input.syncStatusKnown
}

/** GET_SYNC_STATUS 计数字段：缺字段 / 非有限数 → null（禁止填 0 当已同步）。 */
function readSyncStatusCount(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null
}

/** 设置页状态与动作（从 Settings.vue 拆出，供分区子组件复用）。 */
export function useSettingsPage() {
  const { success: showToastSuccess, error: showToastError } = useAppToast()

  type SettingsLoadState = 'loading' | 'ready' | 'error'

  /** 启动时从 URL 解析当前分区。 */
  const activeSection = ref<SettingsSectionId>(
    parseSettingsSectionFromLocationSearch(window.location.search)
  )

  /** 首屏 URL 同步用 replace，避免多占一条 history。 */
  const hasCompletedInitialSectionSync = ref(false)
  /** popstate 恢复分区时跳过写 history，防止与浏览器栈冲突。 */
  let syncingFromPopstate = false

  const commands = ref<ExtensionCommandInfo[]>([])
  const commandsState = ref<SettingsLoadState>('loading')
  const commandsError = ref('')
  const openingShortcuts = ref(false)
  const openShortcutsError = ref('')
  /** 已打开原生快捷键页，待用户返回后静默刷新绑定。 */
  const awaitingShortcutsReturn = ref(false)
  /** 已外跳官网（登录 / 升级 / portal），待回焦刷新鉴权与订阅。 */
  const awaitingWebsiteReturn = ref<AwaitingWebsiteReturnKind | null>(null)
  /** 最近一次 sync.remote_status 成功拉取的墙钟；缺省视为过期。 */
  let lastRemoteSyncFetchedAtMs: number | null = null

  /** 最近一次 loadSyncContext 成功 settle 的墙钟；缺省视为过期。 */
  let lastAuthContextFetchedAtMs: number | null = null
  /** 最近一次可见性触发全量刷新尝试的墙钟（冷却用）。 */
  let lastVisibilitySyncAttemptAtMs: number | null = null

  /** 标记外跳官网意图（登录 / 升级结账 / 账单门户）。 */
  function markAwaitingWebsiteReturn(kind: AwaitingWebsiteReturnKind = 'login'): void {
    awaitingWebsiteReturn.value = kind
  }

  /** 划选浮层是否出现（派生自动作表；UI 只读展示用）。 */
  const selectionToolbarEnabled = ref(true)
  /** 划选动作表（save / find / note；均可隐藏可换位）。 */
  const selectionToolbarActions = ref<SelectionToolbarActionConfig[]>(
    DEFAULT_SELECTION_TOOLBAR_ACTIONS.map(action => ({ ...action }))
  )
  const voiceRecallOpenEnabled = ref(true)
  const savingVoiceRecallOpen = ref(false)
  const captureEchoEnabled = ref(true)
  const savingCaptureEcho = ref(false)
  const voiceResultNotificationEnabled = ref(true)
  const savingVoiceResultNotification = ref(false)
  const chromeBookmarkSyncEnabled = ref(false)
  /** 库内活跃书签条数；null=未知（未加载/失败）。入口显隐与 completed 文案绑此值。 */
  const bookmarkInventoryCount = ref<number | null>(null)
  /** 库内活跃摘录条数；null=未知（未加载/失败）；使用情况栏金库块用。 */
  const excerptInventoryCount = ref<number | null>(null)
  /** 金库四行计数加载态（与 auth/远端配额独立）。 */
  const vaultInventoryState = ref<SettingsLoadState>('loading')
  /** 金库计数失败文案；空串=无错。 */
  const vaultInventoryError = ref('')
  const aiFeaturesEnabled = ref(true)
  const contentExtractEnabled = ref(false)
  /** 内容提炼跨历史 5000 窗扫描状态（session；有则 Settings 展示）。 */
  const contentExtractBeyondScanCapVisible = ref(false)
  const linkStatusSweepEnabled = ref(true)
  const mcpReadOnlyEnabled = ref(false)
  const recallOutcomePairSoftAdjustEnabled = ref(true)
  const dualThreadLocalLearningEnabled = ref(false)
  const dualThreadContributeAggregatesEnabled = ref(false)
  const dualThreadLearningSketch = ref<DualThreadAggregateSketch | null>(null)
  const dualThreadUploadState = ref<DualThreadSketchUploadState>({
    lastSuccessAtIso: null,
    lastAttemptFailed: false
  })
  const dualThreadLearningLoading = ref(false)
  const dualThreadLearningError = ref('')
  const dualThreadDeleteWorking = ref(false)
  const dualThreadDeleteError = ref('')
  const uiLocalePreference = ref<UiLocalePreference>('system')
  const colorModePreference = ref<ColorModePreference>('system')
  const accentPreference = ref<AccentPreference>('sage')
  const settingsState = ref<SettingsLoadState>('loading')
  const settingsError = ref('')
  const savingSelectionToolbar = ref(false)
  /** 划选动作表（可见性/排序）写入中。 */
  const savingSelectionToolbarActions = ref(false)
  const savingChromeBookmarkSync = ref(false)
  const behaviorImportState = ref<BehaviorHistoryImportState | null>(null)
  const behaviorHistoryEnabled = ref(false)
  const behaviorHistoryIntent = ref(false)
  const behaviorHistoryPermissionGranted = ref(false)
  const behaviorHistoryStatsCount = ref(0)
  const savingBehaviorHistory = ref(false)
  const behaviorImportBusy = ref(false)
  const behaviorClearBusy = ref(false)
  const behaviorClearDone = ref(false)
  let behaviorImportListening = false
  let behaviorClearDoneTimer: ReturnType<typeof setTimeout> | null = null
  const savingAiFeatures = ref(false)
  const savingContentExtract = ref(false)
  const savingLinkStatusSweep = ref(false)
  const savingMcpReadOnly = ref(false)
  const savingRecallOutcomeSoftAdjust = ref(false)
  const savingDualThreadLocalLearning = ref(false)
  const savingDualThreadContribute = ref(false)
  const savingUiLocale = ref(false)
  const savingColorMode = ref(false)
  const savingAccent = ref(false)
  const hostedQuotaLoading = ref(false)
  /** 配额区三态：loading / ready / error（匿名与正式同一套，失败不静默）。 */
  const hostedQuotaState = ref<SettingsLoadState>('loading')
  const hostedQuotaText = ref('')
  const hostedQuotaError = ref('')
  /** 已登录非匿名的月配额 used/limit（账号卡额度条；失败则为 null） */
  const hostedQuotaUsed = ref<number | null>(null)
  const hostedQuotaLimit = ref<number | null>(null)
  /** 日额度 used/limit（额度条今日行；失败则为 null） */
  const hostedQuotaDailyUsed = ref<number | null>(null)
  const hostedQuotaDailyLimit = ref<number | null>(null)
  /** 配额重置 ISO；缺失 / null / 匿名 → UI 隐藏重置行（禁止客户端推导） */
  const hostedQuotaResetsAt = ref<string | null>(null)
  /** 匿名试用配额数字（失败走 hostedQuotaError，不静默） */
  const trialLlmUsed = ref<number | null>(null)
  const trialLlmRemaining = ref<number | null>(null)
  const trialLlmLimit = ref<number | null>(null)
  const trialEmbedRemaining = ref<number | null>(null)
  const trialEmbedLimit = ref<number | null>(null)

  const signedIn = ref(false)
  /** 是否已成功读过鉴权态；未成功前不向 resolver 猜 signedIn。 */
  const authStateKnown = ref(false)
  /**
   * 账号栏 auth 态：auth settle 后即 ready（不等远端配额/订阅）。
   * error 仅首轮 fetchAuthState 失败；非首轮失败不回退。
   */
  const accountSectionState = ref<SettingsLoadState>('loading')
  /** refreshSyncStatus 成功后才为 true；未成功前不渲染 0/0 /「未开启」。 */
  const syncStatusKnown = ref(false)
  /** sync 拉取态（与 accountSectionState 解耦；使用情况区失败可重试）。 */
  const syncStatusState = ref<SettingsLoadState>('loading')
  const syncStatusError = ref('')
  /** loadSubscriptionStatus 成功后才为 true；未成功前不渲染 Pro 提示。 */
  const subscriptionKnown = ref(false)
  /** 订阅快照加载态（与 auth 解耦）。 */
  const subscriptionState = ref<SettingsLoadState>('loading')
  const accountEmail = ref('')
  const accountDisplayName = ref('')
  /**
   * 账号称呼（profiles.preferred_name）；与 displayName 解耦。
   * 未登录无值、不可编辑；不上传本机旧 userSettings 覆盖账号。
   */
  const preferredName = ref('')
  /** 称呼行内编辑态 */
  const preferredNameEditing = ref(false)
  const preferredNameDraft = ref('')
  const preferredNameError = ref('')
  const savingPreferredName = ref(false)
  /** 输入框 ref：进入编辑后聚焦全选 */
  const preferredNameInputRef = ref<{
    focus: () => void
    inputEl?: HTMLInputElement | null
  } | null>(null)
  /** 安装级试用令牌（无 userId；非账号） */
  const hasInstallTrialToken = ref(false)
  /** 扩展当前绑定账号 id（与官网 UI 桥 userId 对照） */
  const accountId = ref<string | null>(null)
  /** 官网 UI 桥登录态 userId（无桥行则为 null） */
  const subscriptionIsPro = ref(false)
  /** 本机订阅快照（账号身份签；不新鲜时最多强制再拉一次） */
  const subscriptionSnapshot = ref<SubscriptionSnapshot | null>(null)
  /** 正式账号设备列表 */
  const accountDevices = ref<AccountDeviceListItem[]>([])
  const accountDevicesState = ref<SettingsLoadState>('loading')
  const accountDevicesError = ref('')
  const accountDevicesBusyId = ref<string | null>(null)
  const accountDeviceRenameId = ref<string | null>(null)
  const accountDeviceRenameDraft = ref('')
  const accountDeviceRenameError = ref('')
  const revokeDeviceDialogOpen = ref(false)
  const pendingRevokeDevice = ref<AccountDeviceListItem | null>(null)
  const managePlanBusy = ref(false)
  const managePlanError = ref('')
  /** 账号中性身份签；auth 未就绪时传 null。 */
  const identityState = computed(() =>
    resolveAccountIdentityState({
      signedIn: authStateKnown.value ? signedIn.value : null,
      snapshot: subscriptionSnapshot.value,
      hasInstallTrialToken: authStateKnown.value ? hasInstallTrialToken.value : null
    })
  )
  const syncEnabled = ref(false)
  const syncLocalCount = ref(0)
  const syncAccountOwnerCount = ref(0)
  const syncLocalProfileOwnerCount = ref(0)
  const syncRemoteCount = ref(0)
  /** 账号 owner 待上云摘录数（GET_SYNC_STATUS.pendingPushCount） */
  const pendingPushCount = ref(0)
  /** 活跃条目为 0 时仍可清的偏好/孤儿残留（GET_SYNC_STATUS.hasClearableLocalResidue） */
  const hasClearableLocalResidue = ref(false)
  /** 本机全部可云同步摘录数（GET_SYNC_STATUS.localSyncableCount） */
  const localSyncableCount = ref(0)
  /** localProfile 桶可云同步摘录数（GET_SYNC_STATUS.localProfileSyncableCount） */
  const localProfileSyncableCount = ref(0)
  const savingSync = ref(false)
  /** 同步开关禁用：未登录 / 非 Pro / 开或关同步进行中（防交错点击） */
  const syncToggleDisabled = computed(
    () => !signedIn.value || !subscriptionIsPro.value || savingSync.value
  )
  const runningIncrementalSync = ref(false)
  /** 同步运行态（完成时间 / 进行中 / 失败）；与水位 lastPulledAt 分离。 */
  const syncRuntime = ref<SyncRuntime | null>(null)
  const syncRuntimeKnown = ref(false)
  /**
   * stale running 自愈 tick：对准 startedAt+5min 触发重算，
   * 使 syncIconSpinning / 状态行在页内到点停转（不依赖离页再进）。
   */
  const syncRuntimeStaleTick = ref(0)
  let syncRuntimeStaleTimer: ReturnType<typeof setTimeout> | null = null
  const privacyNoticeAcked = ref(false)
  /** 图片字节隐私 ack ≥ v7（GET_SYNC_STATUS.imagePrivacyNoticeAcked） */
  const imagePrivacyNoticeAcked = ref(false)
  const savingImagePrivacyAck = ref(false)
  /** privacy_sync 弹窗打开时捕获的开关值，作确认失败回滚基准（不以确认瞬间为准）。 */
  const privacySyncEnablePrevious = ref(false)
  /**
   * sync status 拉取序号：仅 refreshSyncStatus 递增。
   * 晚到 status 不得覆盖较新一轮或用户刚切换的 syncEnabled。
   */
  let syncStatusReadSeq = 0
  /**
   * sync_runtime 读序号：仅 loadSyncRuntime 递增。
   * 防 settle idle 与随后 error 落定竞态——晚到的 idle 读不得盖住更新的 error。
   */
  let syncRuntimeReadSeq = 0
  /**
   * auth 上下文序号：仅 loadSyncContext 递增。
   * 与 syncStatusReadSeq 解耦，避免 section watcher 的 refreshSyncStatus 误杀 auth settle。
   */
  let authContextReadSeq = 0
  /**
   * syncEnabled 写入 epoch：用户切换同步时递增。
   * loadSyncContext / refreshSyncStatus 启动时捕获；写回前 epoch 已变则只跳过 syncEnabled。
   */
  let syncEnabledWriteEpoch = 0

  function bumpSyncEnabledWriteEpoch(): void {
    syncEnabledWriteEpoch += 1
  }
  const dataWorking = ref(false)
  const dataError = ref('')
  const exportWorking = ref(false)
  /** 本机摘录媒体用量（data_management）。 */
  const mediaUsageTotalBytes = ref<number | null>(null)
  const mediaUsageBlobCount = ref<number | null>(null)
  const mediaUsageSoftQuotaBytes = ref<number | null>(null)
  const mediaUsageOverSoftQuota = ref(false)
  const mediaUsageState = ref<SettingsLoadState>('loading')
  const mediaUsageClearWorking = ref(false)
  /** Chrome 书签导入状态（capture 区状态行 / 轮询）。 */
  const chromeBookmarkImportState = ref<ChromeBookmarkImportState | null>(null)
  const chromeBookmarkImportQueryFailed = ref(false)
  const chromeBookmarkImportErrorCode = ref<ImportErrorCode | null>(null)
  /** 书签导入进度轮询定时器（仅 capture + running/pending）。 */
  let bookmarkImportListening = false
  /** 分区内登录进行中。 */
  const signingIn = ref(false)
  const restoreWorking = ref(false)
  const restoreFileInputRef = ref<HTMLInputElement | null>(null)

  /** 官网隐私政策 / 服务条款全文 URL。 */
  const websiteBaseUrl = getWebsiteBaseUrl()
  const privacyPolicyUrl = `${websiteBaseUrl}/privacy`
  const termsOfServiceUrl = `${websiteBaseUrl}/terms`
  const pricingUrl = `${websiteBaseUrl}/pricing`
  const faqUrl = `${websiteBaseUrl}/faq`
  /** Support 已并入 FAQ Contact（官网 `/support` 软跳同锚点） */
  const supportUrl = `${websiteBaseUrl}/faq#contact`

  const signOutDialogOpen = ref(false)
  /** 退出弹窗内同步/导出进行中（与 signingOut 并列禁用按钮） */
  const signOutDialogBusy = ref(false)
  /**
   * 退出弹窗 busy 文案（同步中… / 导出中… / 退出中…）。
   * 仅给「触发当前操作」的那颗按钮作 busyLabel；禁止另挂进度行重复同一文案。
   */
  const signOutProgressLabel = ref('')
  /**
   * 哪颗按钮触发了当前 busy（单点）：仅该钮换进行中文案，其余 disabled 且保留原文案。
   * clear=退出登录/确认已保存；anyway=仍然退出；sync=同步后退出；export=导出后退出。
   */
  type SignOutBusyAction = 'clear' | 'anyway' | 'sync' | 'export'
  const signOutBusyAction = ref<SignOutBusyAction | null>(null)
  /**
   * 开启同步同意后继续「同步后退出」。
   * privacy_sync 确认成功后若此标志为 true → 继续 flush + clear。
   */
  const pendingSignOutAfterSyncEnable = ref(false)
  const deleteAccountDialogOpen = ref(false)
  /** 通用危险/确认弹窗（替代 window.confirm） */
  type SettingsConfirmAction =
    | 'clear_local'
    | 'clear_recall_adaptation'
    | 'delete_cloud'
    | 'privacy_sync'
    | 'delete_dual_thread_contributed'
    | 'clear_behavior'

  const confirmDialogAction = ref<SettingsConfirmAction | null>(null)
  const confirmDialogError = ref('')
  /** privacy_sync：显式勾选「已阅读并同意隐私政策」 */
  const privacySyncConsentChecked = ref(false)
  /** privacy_sync 确认后继续执行的开关目标值 */
  const pendingSyncEnable = ref<boolean | null>(null)
  const signingOut = ref(false)
  /** 打开退出弹窗前（含 loadSyncContext）防重复点击 */
  const openingSignOut = ref(false)
  /**
   * 打开退出弹窗的世代号：关闭时递增，作废进行中的取数，避免关后 settle 又改 busy 态。
   */
  let signOutOpenGeneration = 0
  const signOutError = ref('')

  const {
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
  } = useLoginMigrationDialog()

  /**
   * @deprecated 存在计数展示；不作退出分支（GET_SYNC_STATUS.bookmarkNoteCount）
   */
  const bookmarkNoteCount = ref(0)
  /**
   * @deprecated 存在计数展示；不作退出分支（GET_SYNC_STATUS.localOnlyPreferenceCount）
   */
  const localOnlyPreferenceCount = ref(0)
  /** 账号桶偏好 pending（GET_SYNC_STATUS.pendingPreferenceCount） */
  const pendingPreferenceCount = ref(0)
  /** 账号桶附注 pending（GET_SYNC_STATUS.pendingBookmarkNoteCount） */
  const pendingBookmarkNoteCount = ref(0)
  /** localProfile 存活偏好（GET_SYNC_STATUS.localProfilePreferenceCount） */
  const localProfilePreferenceCount = ref(0)
  /** localProfile 存活附注（GET_SYNC_STATUS.localProfileBookmarkNoteCount） */
  const localProfileBookmarkNoteCount = ref(0)
  /** 账号桶可同步 pending 图（GET_SYNC_STATUS.pendingImageCount） */
  const pendingImageCount = ref(0)
  /** 账号桶 ready 图仅缺图片隐私 ack（GET_SYNC_STATUS.imagePrivacyBlockedImageCount） */
  const imagePrivacyBlockedImageCount = ref(0)
  /** localProfile 桶 ready 图（GET_SYNC_STATUS.localProfileImageCount） */
  const localProfileImageCount = ref(0)
  /** 账号桶无法云保全的图（GET_SYNC_STATUS.unpreservableImageCount） */
  const unpreservableImageCount = ref(0)
  /** @deprecated 三计数之和（GET_SYNC_STATUS.readyImageCount） */
  const readyImageCount = ref(0)
  /** 亲写偏好并对齐超限阻断（GET_SYNC_STATUS.assetPreferenceMergeBlocked） */
  const assetPreferenceMergeBlocked = ref(false)
  /** 增量 push 死信条数（GET_SYNC_STATUS.pushDeadLetterCount） */
  const pushDeadLetterCount = ref(0)

  /** 退出弹窗当前分支（pending 口径；未知态不按已同步） */
  const signOutDialogBranch = computed<SignOutDialogBranch>(() =>
    resolveSignOutDialogBranch({
      syncStatusKnown: syncStatusKnown.value,
      syncStatusLoading: syncStatusState.value === 'loading',
      subscriptionKnown: subscriptionKnown.value,
      subscriptionLoading: subscriptionState.value === 'loading',
      canSync: subscriptionIsPro.value,
      syncEnabled: syncEnabled.value,
      pendingPushCount: pendingPushCount.value,
      localProfileSyncableCount: localProfileSyncableCount.value,
      localSyncableCount: localSyncableCount.value,
      pendingPreferenceCount: pendingPreferenceCount.value,
      pendingBookmarkNoteCount: pendingBookmarkNoteCount.value,
      localProfilePreferenceCount: localProfilePreferenceCount.value,
      localProfileBookmarkNoteCount: localProfileBookmarkNoteCount.value,
      pendingImageCount: pendingImageCount.value,
      imagePrivacyBlockedImageCount: imagePrivacyBlockedImageCount.value,
      localProfileImageCount: localProfileImageCount.value,
      unpreservableImageCount: unpreservableImageCount.value,
      readyImageCount: readyImageCount.value
    })
  )

  /** 同步已开、基础隐私已确认但图片 v7 未确认 → 同步区展示重确认面 */
  const showImagePrivacyReconfirm = computed(
    () =>
      signedIn.value &&
      syncEnabled.value &&
      privacyNoticeAcked.value &&
      !imagePrivacyNoticeAcked.value
  )

  /**
   * 下载回退路径：触发下载后须用户确认已保存，才继续清空。
   * null = 无待确认；非 null = 等待确认（zip 已触发下载）。
   */
  const signOutExportAwaitingSaveConfirm = ref(false)

  /**
   * 设置页快捷键静态目录（首帧定行；异步只填键位值）。
   * = `_execute_action` + manifest 自定义命令白名单。
   * 展示序：`voice_recall_open` 置末，紧贴下方语音开关；不改 manifest / 命令行为序。
   */
  const STATIC_SETTINGS_COMMAND_NAMES = [
    OPEN_RECALL_ACTION_COMMAND,
    ...EXTENSION_COMMAND_IDS.filter(id => id !== 'voice_recall_open'),
    'voice_recall_open'
  ] as const

  const commandRows = computed(() => {
    const byName = new Map(commands.value.map(command => [command.name, command]))
    return STATIC_SETTINGS_COMMAND_NAMES.map(name => {
      const live = byName.get(name)
      const command: ExtensionCommandInfo = live ?? {
        name,
        description: name,
        shortcut: ''
      }
      return {
        name,
        title: getExtensionCommandDisplayTitle(command, t),
        shortcutLabel: formatExtensionCommandShortcut(command.shortcut, t),
        unbound: command.shortcut.trim().length === 0
      }
    })
  })

  const activeSectionTab = computed(() => resolveSettingsSectionTab(activeSection.value))
  const activeSectionLabel = computed(() => t(activeSectionTab.value.labelKey))

  const settingsSectionTabsId = useId()
  const settingsPanelId = `${settingsSectionTabsId}-panel`
  const settingsActiveTabId = computed(() => `${settingsSectionTabsId}-tab-${activeSection.value}`)

  const settingsSectionTabItems = computed(() =>
    SETTINGS_SECTION_TABS.map(tab => ({
      id: tab.id,
      label: t(tab.labelKey),
      icon: tab.icon,
      ...(tab.groupLabelKey ? { groupLabel: t(tab.groupLabelKey) } : {})
    }))
  )

  /** 面板内跳转设置分区（同步 `?section=`）。 */
  function openSettingsSection(id: SettingsSectionId): void {
    if (activeSection.value === id) {
      return
    }
    activeSection.value = id
  }

  /** 将当前分区同步到 `?section=`（默认 capture 不写 query）。 */
  function syncActiveSectionToUrl(section: SettingsSectionId): void {
    const writeMode = resolveSettingsHistoryWriteMode({
      isInitialSync: !hasCompletedInitialSectionSync.value,
      fromPopstate: syncingFromPopstate
    })
    if (writeMode === 'skip') {
      return
    }
    writeSettingsSectionToHistory(section, window.location, window.history, writeMode)
  }

  /** 浏览器后退/前进：从 URL 恢复侧栏选中态。 */
  function handlePopState(): void {
    syncingFromPopstate = true
    try {
      const next = readSettingsSectionFromLocation(window.location)
      if (next !== activeSection.value) {
        activeSection.value = next
      }
    } finally {
      syncingFromPopstate = false
    }
  }

  watch(
    activeSection,
    section => {
      // P1-9：切分区清空设置错误，避免跨分区残留
      settingsError.value = ''
      syncActiveSectionToUrl(section)
      hasCompletedInitialSectionSync.value = true
      const plan = planSettingsSectionDataLoad({
        section,
        remoteFetchedAtMs: lastRemoteSyncFetchedAtMs
      })
      // 账户相关三栏：鉴权 settle + 门控并行面；切走后不再后台刷隐藏面
      if (plan.authContext) {
        void loadSyncContext()
      } else if (plan.syncLocalCounts) {
        void refreshSyncStatus({ includeRemote: false })
      }
      // AI 栏只要配额（不在 authContext 三栏内）
      if (plan.hostedQuota && !plan.authContext) {
        void loadHostedQuota()
      }
      if (plan.chromeBookmarkImport) {
        void loadChromeBookmarkImportStatus()
      } else {
        stopBookmarkImportListening()
      }
      if (plan.privacyLearning) {
        void loadDualThreadLearningStatus()
        void refreshBehaviorImportStatus()
      } else {
        stopBehaviorImportListening()
      }
      if (plan.memoryMediaUsage) {
        void loadMemoryMediaUsage()
      }
      if (plan.commands) {
        void loadCommands()
      }
    },
    { immediate: true }
  )

  /** 读库内活跃书签库存；失败返回 false（保留旧值）。 */
  async function loadBookmarkInventoryCount(): Promise<boolean> {
    try {
      const response = await listMemoryItems({ type: 'bookmark', limit: 1 })
      if (response.ok && 'total' in response) {
        bookmarkInventoryCount.value = response.total
        return true
      }
      return false
    } catch {
      return false
    }
  }

  /** 读库内活跃摘录库存；失败返回 false（保留旧值）。 */
  async function loadExcerptInventoryCount(): Promise<boolean> {
    try {
      const response = await listMemoryItems({ type: 'text_excerpt', limit: 1 })
      if (response.ok && 'total' in response) {
        excerptInventoryCount.value = response.total
        return true
      }
      return false
    } catch {
      return false
    }
  }

  /**
   * 使用情况栏金库块：书签 + 摘录并行；与 auth/远端配额独立。
   * 双失败 → error + 字段级文案；单成功仍 ready 并填已到值。
   */
  async function loadVaultInventoryCounts(): Promise<void> {
    vaultInventoryError.value = ''
    if (vaultInventoryState.value !== 'ready') {
      vaultInventoryState.value = 'loading'
    }
    const [bookmarkOk, excerptOk] = await Promise.all([
      loadBookmarkInventoryCount(),
      loadExcerptInventoryCount()
    ])
    if (!bookmarkOk && !excerptOk) {
      vaultInventoryState.value = 'error'
      vaultInventoryError.value = t('settings_usage_vault_inventory_failed')
      return
    }
    vaultInventoryState.value = 'ready'
  }

  /** 查询 Chrome 书签导入状态；失败时置 queryFailed；随后刷新库存（互不影响）。 */
  async function loadChromeBookmarkImportStatus(): Promise<void> {
    try {
      const response = await fetchChromeBookmarkImportStatus()
      if (!response.ok) {
        chromeBookmarkImportState.value = null
        chromeBookmarkImportQueryFailed.value = true
        chromeBookmarkImportErrorCode.value = response.errorCode
        stopBookmarkImportListening()
      } else {
        chromeBookmarkImportState.value = response.state
        chromeBookmarkImportQueryFailed.value = false
        chromeBookmarkImportErrorCode.value = null
        const status = response.state?.status
        if (status === 'running' || status === 'pending') {
          startBookmarkImportListening()
        } else {
          stopBookmarkImportListening()
        }
      }
    } catch {
      chromeBookmarkImportState.value = null
      chromeBookmarkImportQueryFailed.value = true
      chromeBookmarkImportErrorCode.value = null
      stopBookmarkImportListening()
    }
    await loadBookmarkInventoryCount()
  }

  const chromeBookmarkImportStatusView = computed(() =>
    resolveChromeBookmarkImportStatusView(
      chromeBookmarkImportState.value,
      !chromeBookmarkImportQueryFailed.value,
      chromeBookmarkImportErrorCode.value ?? undefined,
      bookmarkInventoryCount.value
    )
  )

  const chromeBookmarkImportStatusKind = computed(() => chromeBookmarkImportStatusView.value.kind)

  /** 书签同步状态行文案（none → 空串；模板靠 kind 决定是否渲染）。 */
  const chromeBookmarkImportStatusCopy = computed(() => {
    const view = chromeBookmarkImportStatusView.value
    if (view.kind === 'none') {
      return ''
    }
    if (view.kind === 'query_failed') {
      return tImportError(view.errorCode ?? 'IMPORT_STATUS_READ_FAILED')
    }
    if (view.kind === 'running') {
      if (view.totalCount != null) {
        return t('settings_chrome_bookmark_sync_progress', [
          String(view.importedCount),
          String(view.totalCount)
        ])
      }
      return t('settings_chrome_bookmark_sync_progress_unknown')
    }
    if (view.kind === 'completed') {
      return t('settings_chrome_bookmark_sync_done', [String(view.bookmarkCount)])
    }
    return tChromeBookmarkImportError(view.errorCode ?? 'BOOKMARK_IMPORT_FAILED')
  })

  /**
   * 书签同步进度条派生：running + 有总量 → 0–1；running 无总量 → undefined；非 running → null（不渲染）。
   */
  const chromeBookmarkImportProgressValue = computed(() =>
    resolveChromeBookmarkImportProgressValue(chromeBookmarkImportStatusView.value)
  )

  /** 书签导入进行中：听 storage.onChanged，首屏已 get 快照。 */
  function startBookmarkImportListening(): void {
    bookmarkImportListening = true
  }

  function stopBookmarkImportListening(): void {
    bookmarkImportListening = false
  }

  /** 账号分区内登录（官网 handoff；成功后由 watchAuthSessionStorage 刷新）。 */
  async function handleSignIn(): Promise<void> {
    if (signingIn.value) {
      return
    }
    signingIn.value = true
    try {
      const response = await authSignIn()
      if (!response.ok) {
        showToastError(t('settings_error_auth_sign_in'))
        return
      }
      markAwaitingWebsiteReturn('login')
    } catch {
      showToastError(t('settings_error_auth_sign_in'))
    } finally {
      signingIn.value = false
    }
  }

  async function loadCommands(options?: { quiet?: boolean }) {
    const quiet = options?.quiet === true
    if (!quiet) {
      commandsState.value = 'loading'
    }
    commandsError.value = ''

    try {
      const response = await fetchExtensionCommands()
      if (!response.ok) {
        commandsState.value = 'error'
        commandsError.value = tCommandsError(response.errorCode)
        return
      }

      commands.value = response.commands
      commandsState.value = 'ready'
    } catch {
      commandsState.value = 'error'
      commandsError.value = t('settings_error_load_commands')
    }
  }

  /** 从 Chrome 快捷键页回到本页时刷新绑定展示。 */
  function refreshCommandsIfReturnedFromShortcuts() {
    if (
      !shouldRefreshExtensionCommandsOnVisibility({
        documentVisible: document.visibilityState === 'visible',
        awaitingShortcutsReturn: awaitingShortcutsReturn.value
      })
    ) {
      return
    }
    awaitingShortcutsReturn.value = false
    void loadCommands({ quiet: true })
  }

  async function handleOpenShortcutsPage() {
    openingShortcuts.value = true
    openShortcutsError.value = ''

    try {
      const response = await openChromeShortcutsPage()
      if (!response.ok) {
        openShortcutsError.value = tCommandsError(response.errorCode)
        return
      }
      awaitingShortcutsReturn.value = true
    } catch {
      openShortcutsError.value = t('settings_error_open_shortcuts')
    } finally {
      openingShortcuts.value = false
    }
  }

  /**
   * 从响应拷贝划选动作表；缺字段 / 旧 SW / 非法值 → sanitize 回落默认，禁止整页崩溃。
   */
  function copySelectionToolbarActionsFromResponse(raw: unknown): SelectionToolbarActionConfig[] {
    if (raw == null) {
      logger.warn('Settings', '划选动作表缺字段，设置页回落默认', {
        reason: 'selection_toolbar_actions_missing'
      })
    }
    return sanitizeSelectionToolbarActions(raw).actions.map(action => ({ ...action }))
  }

  async function loadUserSettings() {
    settingsState.value = 'loading'
    settingsError.value = ''

    try {
      const response = await fetchUserSettings()
      if (!response.ok) {
        settingsState.value = 'error'
        // 分发层失败码非 Settings 码，不能走 tSettingsError（会得到 undefined）
        const code = response.errorCode as string
        if (
          code === 'MESSAGE_HANDLER_FAILED' ||
          code === 'MESSAGE_NO_RESPONSE' ||
          code === 'MESSAGE_SEND_FAILED' ||
          code === 'MESSAGE_DISPATCH_FAILED'
        ) {
          logger.warn('Settings', '读取设置消息分发失败', {
            error: 'error' in response ? response.error : undefined
          })
          settingsError.value = t('settings_error_load')
        } else {
          settingsError.value = tSettingsError(response.errorCode)
        }
        return
      }

      selectionToolbarActions.value = copySelectionToolbarActionsFromResponse(
        response.settings.selectionToolbarActions
      )
      selectionToolbarEnabled.value = deriveSelectionToolbarEnabled(selectionToolbarActions.value)
      voiceRecallOpenEnabled.value = response.settings.voiceRecallOpenEnabled
      captureEchoEnabled.value = response.settings.captureEchoEnabled
      voiceResultNotificationEnabled.value = response.settings.voiceResultNotificationEnabled
      chromeBookmarkSyncEnabled.value = response.settings.chromeBookmarkSyncEnabled
      aiFeaturesEnabled.value = response.settings.aiFeaturesEnabled
      contentExtractEnabled.value = response.settings.contentExtractEnabled
      linkStatusSweepEnabled.value = response.settings.linkStatusSweepEnabled
      mcpReadOnlyEnabled.value = response.settings.mcpReadOnlyEnabled
      recallOutcomePairSoftAdjustEnabled.value =
        response.settings.recallOutcomePairSoftAdjustEnabled
      dualThreadLocalLearningEnabled.value = response.settings.dualThreadLocalLearningEnabled
      dualThreadContributeAggregatesEnabled.value =
        response.settings.dualThreadContributeAggregatesEnabled
      uiLocalePreference.value = response.settings.uiLocalePreference
      colorModePreference.value = response.settings.colorModePreference
      accentPreference.value = response.settings.accentPreference
      settingsState.value = 'ready'
      void refreshBehaviorImportStatus()
      void refreshContentExtractOwnerScanStatus()
      if (activeSection.value === 'privacy') {
        void loadDualThreadLearningStatus()
      }
    } catch (error) {
      settingsState.value = 'error'
      logger.warn('Settings', '设置页加载抛错', {
        error: error instanceof Error ? error.message : String(error)
      })
      settingsError.value = t('settings_error_load')
    }
  }

  /** 读取内容提炼跨 5000 窗扫描状态（有则 Settings AI 区可见提示）。 */
  async function refreshContentExtractOwnerScanStatus(): Promise<void> {
    try {
      const status = await readContentExtractOwnerScanStatus()
      contentExtractBeyondScanCapVisible.value = status != null
    } catch {
      contentExtractBeyondScanCapVisible.value = false
    }
  }

  /** 加载中或写盘中时，动作标签禁用交互。 */
  const selectionToolbarActionsDisabled = computed(
    () =>
      settingsState.value !== 'ready' ||
      savingSelectionToolbar.value ||
      savingSelectionToolbarActions.value
  )

  async function persistSelectionToolbarActions(
    nextActions: SelectionToolbarActionConfig[]
  ): Promise<boolean> {
    savingSelectionToolbarActions.value = true
    settingsError.value = ''
    try {
      const response = await updateUserSettings({ selectionToolbarActions: nextActions })
      if (!response.ok) {
        settingsError.value = tSettingsError(response.errorCode)
        return false
      }
      selectionToolbarActions.value = copySelectionToolbarActionsFromResponse(
        response.settings.selectionToolbarActions
      )
      selectionToolbarEnabled.value = deriveSelectionToolbarEnabled(selectionToolbarActions.value)
      return true
    } catch {
      settingsError.value = t('settings_error_update')
      return false
    } finally {
      savingSelectionToolbarActions.value = false
    }
  }

  /** 划选动作可见性；允许全关（= 关闭菜单）。 */
  async function handleSelectionToolbarActionVisibility(
    id: SelectionToolbarActionId,
    visible: boolean
  ): Promise<void> {
    if (selectionToolbarActionsDisabled.value) {
      return
    }
    const resolved = setSelectionToolbarActionVisible(selectionToolbarActions.value, id, visible)
    await persistSelectionToolbarActions(resolved.actions)
  }

  /** 点击标签：切换该动作可见性。 */
  async function handleSelectionToolbarActionToggle(id: SelectionToolbarActionId): Promise<void> {
    const current = selectionToolbarActions.value.find(action => action.id === id)
    const nextVisible = !(current?.visible ?? false)
    await handleSelectionToolbarActionVisibility(id, nextVisible)
  }

  /** 划选动作拖拽落位后按新序写盘。 */
  async function handleSelectionToolbarActionsReorder(
    orderedIds: readonly SelectionToolbarActionId[]
  ): Promise<void> {
    if (selectionToolbarActionsDisabled.value) {
      return
    }
    const next = reorderSelectionToolbarActions(selectionToolbarActions.value, orderedIds)
    await persistSelectionToolbarActions(next)
  }

  async function handleVoiceRecallOpenToggle(nextValue: boolean) {
    savingVoiceRecallOpen.value = true
    settingsError.value = ''
    try {
      const response = await updateUserSettings({ voiceRecallOpenEnabled: nextValue })
      if (!response.ok) {
        settingsError.value = tSettingsError(response.errorCode)
        return
      }
      voiceRecallOpenEnabled.value = response.settings.voiceRecallOpenEnabled
    } catch {
      settingsError.value = t('settings_error_update')
    } finally {
      savingVoiceRecallOpen.value = false
    }
  }

  async function handleCaptureEchoToggle(nextValue: boolean) {
    savingCaptureEcho.value = true
    settingsError.value = ''
    try {
      const response = await updateUserSettings({ captureEchoEnabled: nextValue })
      if (!response.ok) {
        settingsError.value = tSettingsError(response.errorCode)
        return
      }
      captureEchoEnabled.value = response.settings.captureEchoEnabled
    } catch {
      settingsError.value = t('settings_error_update')
    } finally {
      savingCaptureEcho.value = false
    }
  }

  async function handleVoiceResultNotificationToggle(nextValue: boolean) {
    savingVoiceResultNotification.value = true
    settingsError.value = ''
    try {
      const response = await updateUserSettings({ voiceResultNotificationEnabled: nextValue })
      if (!response.ok) {
        settingsError.value = tSettingsError(response.errorCode)
        return
      }
      voiceResultNotificationEnabled.value = response.settings.voiceResultNotificationEnabled
    } catch {
      settingsError.value = t('settings_error_update')
    } finally {
      savingVoiceResultNotification.value = false
    }
  }

  /** Chrome 书签同步开关（开=全量+跟随；关=保留已入库、停跟随 · ADR-031）。 */
  async function handleChromeBookmarkSyncToggle(nextValue: boolean) {
    savingChromeBookmarkSync.value = true
    settingsError.value = ''

    try {
      const response = await updateUserSettings({ chromeBookmarkSyncEnabled: nextValue })
      if (!response.ok) {
        settingsError.value = tSettingsError(response.errorCode)
        return
      }

      chromeBookmarkSyncEnabled.value = response.settings.chromeBookmarkSyncEnabled
      await loadChromeBookmarkImportStatus()
      const status = chromeBookmarkImportState.value?.status
      if (nextValue && (status === 'running' || status === 'pending')) {
        startBookmarkImportListening()
      } else if (!nextValue) {
        stopBookmarkImportListening()
      }
    } catch {
      settingsError.value = t('settings_error_update')
    } finally {
      savingChromeBookmarkSync.value = false
    }
  }

  function stopBehaviorImportListening(): void {
    behaviorImportListening = false
  }

  function startBehaviorImportListening(): void {
    behaviorImportListening = true
  }

  async function refreshBehaviorImportStatus(): Promise<void> {
    try {
      const response = await fetchBehaviorHistoryImportStatus()
      if (!response.ok) {
        return
      }
      behaviorImportState.value = response.state
      behaviorHistoryEnabled.value = response.enabled
      behaviorHistoryIntent.value = response.intent
      behaviorHistoryPermissionGranted.value = response.permissionGranted
      behaviorHistoryStatsCount.value = response.statsCount
      if (response.state?.status === 'running') {
        startBehaviorImportListening()
      } else {
        stopBehaviorImportListening()
        behaviorImportBusy.value = false
      }
    } catch {
      // 推送刷新失败不打断 UI
    }
  }

  const behaviorImportStatusCopy = computed(() => {
    const view = resolveBehaviorHistoryStatusView({
      enabled: behaviorHistoryEnabled.value,
      intent: behaviorHistoryIntent.value,
      permissionGranted: behaviorHistoryPermissionGranted.value,
      statsCount: behaviorHistoryStatsCount.value,
      state: behaviorImportState.value,
      busy: savingBehaviorHistory.value || behaviorImportBusy.value
    })
    switch (view.kind) {
      case 'off':
        return t('settings_behavior_off_status')
      case 'off_with_data':
        return t('settings_behavior_off_with_data_status', [String(view.count)])
      case 'permission_missing':
        return t('settings_behavior_permission_missing_status')
      case 'working':
        return t('settings_behavior_import_progress', [String(view.count)])
      case 'on':
        return t('settings_behavior_on_status', [String(view.count)])
      case 'denied':
        return t('settings_behavior_import_permission_denied')
      case 'failed':
        return t('settings_behavior_import_failed')
      default:
        return ''
    }
  })

  /** 浏览习惯进度条：busy 或 running → 不确定态。 */
  const showBehaviorImportProgress = computed(() =>
    shouldShowBehaviorImportProgress(
      savingBehaviorHistory.value || behaviorImportBusy.value,
      behaviorImportState.value?.status
    )
  )

  /** 状态行旋转：runtime running / 本地开启中 / 手动增量——任一为真。 */
  const syncIconSpinning = computed(() => {
    // 依赖 stale tick，到点后重算 isSyncRuntimeRunningFresh
    void syncRuntimeStaleTick.value
    return isSyncIconSpinning({
      runtimeRunningFresh: isSyncRuntimeRunningFresh(syncRuntime.value, Date.now()),
      enabling: savingSync.value && syncEnabled.value,
      runningIncrementalSync: runningIncrementalSync.value
    })
  })

  /** 状态行文案四态（含本地 spinning 优先）。 */
  const syncStatusView = computed(() => {
    void syncRuntimeStaleTick.value
    return resolveSyncStatusView({
      runtimeKnown: syncRuntimeKnown.value,
      runtime: syncRuntime.value,
      nowMs: Date.now(),
      localSpinning: syncIconSpinning.value
    })
  })

  /**
   * 落定空窗 / 同阶段单调：上一帧 counted latch。
   * 必须非响应式：若用 ref 且 computed 读取、watch(presentation) 写回 → Maximum recursive updates。
   * 只在 watch(输入) 回调里推进；computed 只读计算。
   */
  let syncProgressCountedLatch: SyncProgressCountedLatch | null = null

  /** 同步行进度：本阶段原始计数 / 未知段中间空槽 / 空闲收起。 */
  const syncProgressPresentation = computed(() => {
    void syncRuntimeStaleTick.value
    return resolveSyncProgressPresentation({
      runtime: syncRuntime.value,
      runningUi: syncIconSpinning.value,
      previousCounted: syncProgressCountedLatch
    })
  })

  watch(
    [syncRuntime, syncIconSpinning, syncRuntimeStaleTick, syncStatusView],
    () => {
      const presentation = resolveSyncProgressPresentation({
        runtime: syncRuntime.value,
        runningUi: syncIconSpinning.value,
        previousCounted: syncProgressCountedLatch
      })
      syncProgressCountedLatch = advanceSyncProgressCountedLatch({
        previous: syncProgressCountedLatch,
        presentation,
        runningUi: syncIconSpinning.value,
        statusKind: syncStatusView.value.kind
      })
    },
    { immediate: true }
  )

  /** running 时挂 timer；到 startedAt+5min 触发 tick；换 runtime / 卸载时清理。 */
  function scheduleSyncRuntimeStaleHeal(runtime: SyncRuntime | null): void {
    if (syncRuntimeStaleTimer != null) {
      clearTimeout(syncRuntimeStaleTimer)
      syncRuntimeStaleTimer = null
    }
    if (!runtime || runtime.state !== 'running' || !runtime.startedAt) {
      return
    }
    const startedMs = Date.parse(runtime.startedAt)
    if (!Number.isFinite(startedMs)) {
      return
    }
    const delay = Math.max(0, startedMs + SYNC_RUNTIME_STALE_RUNNING_MS - Date.now())
    syncRuntimeStaleTimer = setTimeout(() => {
      syncRuntimeStaleTimer = null
      syncRuntimeStaleTick.value += 1
    }, delay)
  }

  watch(
    syncRuntime,
    runtime => {
      scheduleSyncRuntimeStaleHeal(runtime)
    },
    { immediate: true }
  )

  /** 使用情况金库「上次同步」：与状态行同一 lastCompletedAt。 */
  const syncLastCompletedAtLabel = computed(() => {
    const raw = syncRuntime.value?.lastCompletedAt
    if (!raw) {
      return null
    }
    const label = formatLocalizedDateTime(raw)
    return label || null
  })

  /**
   * 浏览习惯开关。
   * 开启：手势内 request history → 持久化 → 触发读取；关闭：持久化并停读取。
   */
  async function handleBehaviorHistoryToggle(nextValue: boolean) {
    if (savingBehaviorHistory.value || behaviorImportBusy.value) {
      return
    }
    savingBehaviorHistory.value = true
    settingsError.value = ''
    try {
      if (nextValue) {
        // 第一个 await 必须是 permissions.request：用户手势只活到本 handler 的首个 await；
        // 若先发消息 / 写 settings，SW 内再 request 会丢手势、永不弹窗。
        let granted = false
        if (chrome.permissions?.request) {
          granted = await chrome.permissions.request({ permissions: ['history'] })
        }
        if (granted) {
          const settingsResponse = await updateUserSettings({ behaviorHistoryEnabled: true })
          if (!settingsResponse.ok) {
            settingsError.value = tSettingsError(settingsResponse.errorCode)
            return
          }
        }
        // 无论授权/拒绝都发消息：拒绝则 SW 写 failed + PERMISSION_DENIED，状态行报真实原因
        behaviorImportBusy.value = true
        const response = await importBehaviorHistoryMessage()
        if (!response.ok) {
          settingsError.value = tImportError(response.errorCode)
          behaviorImportBusy.value = false
          await refreshBehaviorImportStatus()
          return
        }
        behaviorImportState.value = response.state
        if (response.state.status === 'running') {
          startBehaviorImportListening()
        } else {
          behaviorImportBusy.value = false
        }
        await refreshBehaviorImportStatus()
        return
      }

      const settingsResponse = await updateUserSettings({ behaviorHistoryEnabled: false })
      if (!settingsResponse.ok) {
        settingsError.value = tSettingsError(settingsResponse.errorCode)
        return
      }
      await refreshBehaviorImportStatus()
    } catch {
      settingsError.value = t('settings_error_update')
    } finally {
      savingBehaviorHistory.value = false
    }
  }

  /** 打开清除行为数据确认。 */
  function handleClearBehaviorHistory() {
    confirmDialogError.value = ''
    confirmDialogAction.value = 'clear_behavior'
  }

  /** 清除当前 owner 行为数据（确认后执行）。 */
  async function executeClearBehaviorHistory(): Promise<boolean> {
    if (behaviorClearBusy.value) {
      return false
    }
    behaviorClearBusy.value = true
    behaviorClearDone.value = false
    settingsError.value = ''
    if (behaviorClearDoneTimer !== null) {
      clearTimeout(behaviorClearDoneTimer)
      behaviorClearDoneTimer = null
    }
    try {
      const response = await clearBehaviorHistoryMessage()
      if (!response.ok) {
        confirmDialogError.value = tImportError(response.errorCode)
        return false
      }
      behaviorImportState.value = null
      await refreshBehaviorImportStatus()
      behaviorClearDone.value = true
      behaviorClearDoneTimer = setTimeout(() => {
        behaviorClearDone.value = false
        behaviorClearDoneTimer = null
      }, 2500)
      return true
    } catch {
      confirmDialogError.value = t('settings_error_update')
      return false
    } finally {
      behaviorClearBusy.value = false
    }
  }

  /** AI 功能开关（线索理解 + Capture enrichment）。 */
  async function handleAiFeaturesToggle(nextValue: boolean) {
    savingAiFeatures.value = true
    settingsError.value = ''

    try {
      const response = await updateUserSettings({ aiFeaturesEnabled: nextValue })
      if (!response.ok) {
        settingsError.value = tSettingsError(response.errorCode)
        return
      }

      aiFeaturesEnabled.value = response.settings.aiFeaturesEnabled
    } catch {
      settingsError.value = t('settings_error_update')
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
        return
      }

      contentExtractEnabled.value = response.settings.contentExtractEnabled
    } catch {
      settingsError.value = t('settings_error_update')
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
        return
      }

      linkStatusSweepEnabled.value = response.settings.linkStatusSweepEnabled
    } catch {
      settingsError.value = t('settings_error_update')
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
        return
      }
      recallOutcomePairSoftAdjustEnabled.value =
        response.settings.recallOutcomePairSoftAdjustEnabled
    } catch {
      settingsError.value = t('settings_error_update')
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
        return
      }
      mcpReadOnlyEnabled.value = response.settings.mcpReadOnlyEnabled
      if (signedIn.value) {
        const sync = await setMcpReadOnly(nextValue)
        if (!sync.ok) {
          settingsError.value = tAccountSyncError(sync.errorCode)
        }
      }
    } catch {
      settingsError.value = t('settings_error_update')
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
        return
      }
      dualThreadLocalLearningEnabled.value = response.settings.dualThreadLocalLearningEnabled
      if (!nextValue) {
        dualThreadLearningSketch.value = null
      } else {
        await loadDualThreadLearningStatus()
      }
    } catch {
      settingsError.value = t('settings_error_update')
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
        return
      }
      dualThreadContributeAggregatesEnabled.value =
        response.settings.dualThreadContributeAggregatesEnabled
      if (nextValue) {
        await loadDualThreadLearningStatus()
      }
    } catch {
      settingsError.value = t('settings_error_update')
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

  /**
   * 界面语言偏好；写入 storage 后整页 reload，使所有入口重新 `initUiLocaleFromSettings`。
   */
  async function handleUiLocalePreferenceChange(nextValue: UiLocalePreference) {
    if (nextValue === uiLocalePreference.value) {
      return
    }
    savingUiLocale.value = true
    settingsError.value = ''
    try {
      const response = await updateUserSettings({ uiLocalePreference: nextValue })
      if (!response.ok) {
        settingsError.value = tSettingsError(response.errorCode)
        return
      }
      uiLocalePreference.value = response.settings.uiLocalePreference
      window.location.reload()
    } catch {
      settingsError.value = t('settings_error_update')
    } finally {
      savingUiLocale.value = false
    }
  }

  /**
   * 颜色模式；写入后即时套用（无需 reload）；storage.onChanged 同步其它已开扩展页。
   */
  async function handleColorModePreferenceChange(nextValue: ColorModePreference) {
    if (nextValue === colorModePreference.value) {
      return
    }
    savingColorMode.value = true
    settingsError.value = ''
    const previous = colorModePreference.value
    // 先本地套用，避免等 round-trip 闪一下；有 VT 则圆形扩散，否则直切
    colorModePreference.value = nextValue
    runColorSchemeViewTransition(() => {
      applyColorModePreferenceToDocument(nextValue)
    })
    try {
      const response = await updateUserSettings({ colorModePreference: nextValue })
      if (!response.ok) {
        colorModePreference.value = previous
        applyColorModePreferenceToDocument(previous)
        settingsError.value = tSettingsError(response.errorCode)
        return
      }
      colorModePreference.value = response.settings.colorModePreference
      applyColorModePreferenceToDocument(response.settings.colorModePreference)
    } catch {
      colorModePreference.value = previous
      applyColorModePreferenceToDocument(previous)
      settingsError.value = t('settings_error_update')
    } finally {
      savingColorMode.value = false
    }
  }

  /**
   * Accent 强调色；写入后即时套用（无需 reload）；storage.onChanged 同步其它已开扩展页与注入面。
   */
  async function handleAccentPreferenceChange(nextValue: AccentPreference) {
    if (nextValue === accentPreference.value) {
      return
    }
    savingAccent.value = true
    settingsError.value = ''
    const previous = accentPreference.value
    accentPreference.value = nextValue
    applyAccentPreferenceToDocument(nextValue)
    try {
      const response = await updateUserSettings({ accentPreference: nextValue })
      if (!response.ok) {
        accentPreference.value = previous
        applyAccentPreferenceToDocument(previous)
        settingsError.value = tSettingsError(response.errorCode)
        return
      }
      accentPreference.value = response.settings.accentPreference
      applyAccentPreferenceToDocument(response.settings.accentPreference)
    } catch {
      accentPreference.value = previous
      applyAccentPreferenceToDocument(previous)
      settingsError.value = t('settings_error_update')
    } finally {
      savingAccent.value = false
    }
  }

  /**
   * 刷新托管 Clue LLM 配额展示；匿名账号 / 安装级试用令牌另填 trial* 数字。
   * 开头不清空既有数字/文案：仅成功回包替换；失败保留旧值并字段级报错（试用不再静默）。
   * 未登录但有试用令牌时仍可读配额；无任何 Bearer → 引导登录。
   */
  async function applyHostedQuotaSnapshot(quota: {
    tier: string
    used: number
    limit: number
    remaining: number
    dailyUsed: number
    dailyLimit: number
    resetsAt?: string | null
    embedRemaining?: number
    embedLimit?: number
  }): Promise<void> {
    if (quota.tier === 'anonymous' || quota.tier === 'trial') {
      trialLlmUsed.value = quota.used
      trialLlmRemaining.value = quota.remaining
      trialLlmLimit.value = quota.limit
      hostedQuotaDailyUsed.value = quota.dailyUsed
      hostedQuotaDailyLimit.value = quota.dailyLimit
      hostedQuotaResetsAt.value = null
      if (typeof quota.embedRemaining === 'number' && typeof quota.embedLimit === 'number') {
        trialEmbedRemaining.value = quota.embedRemaining
        trialEmbedLimit.value = quota.embedLimit
      }
      hostedQuotaText.value = t('settings_ai_quota_summary', [
        t('settings_trial_account_title'),
        String(quota.used),
        String(quota.limit),
        String(quota.dailyUsed),
        String(quota.dailyLimit)
      ])
      hostedQuotaState.value = 'ready'
      return
    }
    hostedQuotaUsed.value = quota.used
    hostedQuotaLimit.value = quota.limit
    hostedQuotaDailyUsed.value = quota.dailyUsed
    hostedQuotaDailyLimit.value = quota.dailyLimit
    hostedQuotaResetsAt.value = typeof quota.resetsAt === 'string' ? quota.resetsAt : null
    hostedQuotaText.value = t('settings_ai_quota_summary', [
      quota.tier === 'pro'
        ? t('settings_subscription_tier_pro')
        : t('settings_subscription_tier_free'),
      String(quota.used),
      String(quota.limit),
      String(quota.dailyUsed),
      String(quota.dailyLimit)
    ])
    hostedQuotaState.value = 'ready'
  }

  async function loadHostedQuota(): Promise<void> {
    hostedQuotaError.value = ''
    if (!signedIn.value && !hasInstallTrialToken.value) {
      hostedQuotaText.value = t('settings_ai_quota_sign_in')
      hostedQuotaState.value = 'ready'
      hostedQuotaLoading.value = false
      return
    }
    hostedQuotaLoading.value = true
    if (hostedQuotaState.value !== 'ready') {
      hostedQuotaState.value = 'loading'
    }
    try {
      // 经 SW 协调核：热快照零网络；动作回填后不再单独多拉
      const response = await fetchAiHostedQuota()
      if (!response.ok) {
        if (!signedIn.value && response.errorCode === 'AI_HOSTED_QUOTA_AUTH_REQUIRED') {
          // 试用令牌缺失/失效：诚实引导登录，不装成有额度
          hostedQuotaText.value = t('settings_ai_quota_sign_in')
          hostedQuotaError.value = t('settings_trial_token_unavailable')
          hostedQuotaState.value = 'error'
          return
        }
        hostedQuotaError.value = tSettingsError(response.errorCode)
        hostedQuotaState.value = 'error'
        return
      }
      await applyHostedQuotaSnapshot(response.quota)
    } catch {
      hostedQuotaError.value = readBrowserOnline()
        ? t('settings_ai_quota_failed')
        : t('settings_ai_quota_failed_offline')
      hostedQuotaState.value = 'error'
    } finally {
      hostedQuotaLoading.value = false
    }
  }

  /**
   * 刷新同步状态。本机计数始终更新；远端仅 includeRemote 时写入并刷新 TTL。
   * `includeRemote` 缺省按当前分区 + 远端新鲜窗门控。
   */
  async function refreshSyncStatus(options?: { includeRemote?: boolean; forceRemote?: boolean }) {
    const seq = ++syncStatusReadSeq
    const syncEpochAtStart = syncEnabledWriteEpoch
    const plan = planSettingsSectionDataLoad({
      section: activeSection.value,
      remoteFetchedAtMs: lastRemoteSyncFetchedAtMs,
      forceSyncRemote: options?.forceRemote === true
    })
    const includeRemote =
      options?.includeRemote === true
        ? true
        : options?.includeRemote === false
          ? false
          : plan.syncRemoteStatus
    syncStatusError.value = ''
    if (syncStatusState.value !== 'ready') {
      syncStatusState.value = 'loading'
    }
    try {
      const response = await fetchSyncStatus(includeRemote ? undefined : { includeRemote: false })
      if (seq !== syncStatusReadSeq) {
        return
      }
      if (!response.ok) {
        const message = tAccountSyncError(response.errorCode)
        syncStatusError.value = message
        syncStatusState.value = 'error'
        showToastError(message)
        return
      }
      // savingSync / 用户刚切换 epoch 变了：只跳过 syncEnabled；计数字段照常
      if (!savingSync.value && syncEpochAtStart === syncEnabledWriteEpoch) {
        syncEnabled.value = response.syncEnabled
      }
      syncLocalCount.value = response.localCount
      syncAccountOwnerCount.value = response.accountOwnerCount
      syncLocalProfileOwnerCount.value = response.localProfileOwnerCount
      // 退出相关计数：缺字段 = 未知，禁止 ?? 0 当已同步
      const nextPendingPush = readSyncStatusCount(response.pendingPushCount)
      const nextLocalSyncable = readSyncStatusCount(response.localSyncableCount)
      const nextLocalProfileSyncable = readSyncStatusCount(response.localProfileSyncableCount)
      const nextPendingPreference = readSyncStatusCount(response.pendingPreferenceCount)
      const nextPendingBookmarkNote = readSyncStatusCount(response.pendingBookmarkNoteCount)
      const nextLocalProfilePreference = readSyncStatusCount(response.localProfilePreferenceCount)
      const nextLocalProfileBookmarkNote = readSyncStatusCount(
        response.localProfileBookmarkNoteCount
      )
      const nextPendingImage = readSyncStatusCount(response.pendingImageCount)
      const nextImagePrivacyBlocked = readSyncStatusCount(response.imagePrivacyBlockedImageCount)
      const nextLocalProfileImage = readSyncStatusCount(response.localProfileImageCount)
      const nextUnpreservableImage = readSyncStatusCount(response.unpreservableImageCount)
      const nextReadyImage = readSyncStatusCount(response.readyImageCount)
      if (
        nextPendingPush == null ||
        nextLocalSyncable == null ||
        nextLocalProfileSyncable == null ||
        nextPendingPreference == null ||
        nextPendingBookmarkNote == null ||
        nextLocalProfilePreference == null ||
        nextLocalProfileBookmarkNote == null ||
        nextPendingImage == null ||
        nextImagePrivacyBlocked == null ||
        nextLocalProfileImage == null ||
        nextUnpreservableImage == null ||
        nextReadyImage == null
      ) {
        syncStatusError.value = t('settings_error_sync_status')
        syncStatusState.value = 'error'
        syncStatusKnown.value = false
        showToastError(t('settings_error_sync_status'))
        return
      }
      pendingPushCount.value = nextPendingPush
      localSyncableCount.value = nextLocalSyncable
      localProfileSyncableCount.value = nextLocalProfileSyncable
      pendingPreferenceCount.value = nextPendingPreference
      pendingBookmarkNoteCount.value = nextPendingBookmarkNote
      localProfilePreferenceCount.value = nextLocalProfilePreference
      localProfileBookmarkNoteCount.value = nextLocalProfileBookmarkNote
      pendingImageCount.value = nextPendingImage
      imagePrivacyBlockedImageCount.value = nextImagePrivacyBlocked
      localProfileImageCount.value = nextLocalProfileImage
      unpreservableImageCount.value = nextUnpreservableImage
      readyImageCount.value = nextReadyImage
      // deprecated 存在计数：仅展示；缺字段保持旧值不填 0
      const nextBookmarkNoteExistence = readSyncStatusCount(response.bookmarkNoteCount)
      if (nextBookmarkNoteExistence != null) {
        bookmarkNoteCount.value = nextBookmarkNoteExistence
      }
      const nextPreferenceExistence = readSyncStatusCount(response.localOnlyPreferenceCount)
      if (nextPreferenceExistence != null) {
        localOnlyPreferenceCount.value = nextPreferenceExistence
      }
      assetPreferenceMergeBlocked.value = response.assetPreferenceMergeBlocked === true
      pushDeadLetterCount.value =
        typeof response.pushDeadLetterCount === 'number' && response.pushDeadLetterCount > 0
          ? Math.floor(response.pushDeadLetterCount)
          : 0
      hasClearableLocalResidue.value = response.hasClearableLocalResidue === true
      privacyNoticeAcked.value = response.privacyNoticeAcked
      imagePrivacyNoticeAcked.value = response.imagePrivacyNoticeAcked === true
      // 远端：跳过本轮则保留旧值；超 maxStale 则未知不猜；网络不确定不清登录
      const remoteApply = resolveSyncRemoteApply({
        remoteCount: response.remoteCount,
        lastRemoteFetchedAtMs: lastRemoteSyncFetchedAtMs,
        ...(response.remoteSkipped === true ? { remoteSkipped: true } : {}),
        ...(response.remoteStatusUnknown === true ? { remoteStatusUnknown: true } : {})
      })
      if (remoteApply.nextRemoteCount !== null) {
        syncRemoteCount.value = remoteApply.nextRemoteCount
      }
      if (remoteApply.nextFetchedAtMs !== undefined) {
        lastRemoteSyncFetchedAtMs = remoteApply.nextFetchedAtMs
      }
      syncStatusKnown.value = true
      syncStatusState.value = 'ready'
      void loadSyncRuntime()
    } catch {
      if (seq !== syncStatusReadSeq) {
        return
      }
      syncStatusError.value = t('settings_error_sync_status')
      syncStatusState.value = 'error'
      showToastError(t('settings_error_sync_status'))
    }
  }

  /**
   * 拉取账号区上下文。auth settle 后即 ready（不等远端）；
   * sync / subscription / hostedQuota / vaultInventory / devices 按当前分区门控并行。
   * 仅首轮 fetchAuthState 失败置 error。非首轮失败不回退状态。
   * auth 序号与 refreshSyncStatus 解耦，避免并行 refresh 误杀本轮 settle。
   * @param options.forceSubscription 外跳返回时强制刷新订阅快照（透传 loadSubscriptionStatus）
   * @param options.forceAuthContext 会话变更 / 外跳返回：即使当前非账户三栏也 settle 鉴权
   */
  async function loadSyncContext(options?: {
    forceSubscription?: boolean
    forceAuthContext?: boolean
    subscriptionForceReason?:
      'user_explicit_retry' | 'post_checkout_return' | 'billing_portal_return'
    subscriptionReconcile?: boolean
  }) {
    const seq = ++authContextReadSeq
    const syncEpochAtStart = syncEnabledWriteEpoch
    const isFirstRound = accountSectionState.value !== 'ready'
    const forceSubscription = options?.forceSubscription === true
    // 本函数被调用 = 显式 settle 鉴权；并行远端面仍按当前分区门控（devices 仅 account）
    const plan = planSettingsSectionDataLoad({
      section: activeSection.value,
      remoteFetchedAtMs: lastRemoteSyncFetchedAtMs,
      forceAuthContext: true,
      forceSyncRemote: forceSubscription || options?.forceAuthContext === true
    })
    try {
      const response = await fetchAuthState()
      if (seq !== authContextReadSeq) {
        return
      }
      if (!response.ok) {
        showToastError(tAccountSyncError(response.errorCode))
        if (isFirstRound) {
          accountSectionState.value = 'error'
        }
        return
      }

      const nextAccountId = response.binding?.accountId?.trim() || null
      // 退登 / 换号：清了解卡布局提示，避免旧账号骨架串到新会话
      if (accountId.value !== nextAccountId || (!response.signedIn && signedIn.value)) {
        clearUnderstandingLayoutHint()
      }

      authStateKnown.value = true
      signedIn.value = response.signedIn
      accountEmail.value = response.email?.trim() ?? ''
      accountDisplayName.value = response.displayName?.trim() ?? ''
      hasInstallTrialToken.value = response.hasInstallTrialToken === true
      accountId.value = nextAccountId
      // savingSync / 用户刚切换：只跳过 syncEnabled；auth 字段与 ready 照常 settle
      if (!savingSync.value && syncEpochAtStart === syncEnabledWriteEpoch) {
        syncEnabled.value = response.syncPrefs.enabled
      }
      // 称呼跟账号：登录态拉远端；未登录清空（本机旧值不覆盖账号）
      if (response.signedIn) {
        preferredName.value = response.preferredName?.trim() ?? preferredName.value
        // 称呼仅账户区需要远端补齐；其它栏用 auth 包内缓存即可
        if (activeSection.value === 'account') {
          void loadPreferredName()
        }
      } else {
        preferredName.value = ''
      }
      // auth 已 settle → 账号/使用情况/同步壳可独立填充，不再等远端瀑布
      if (isFirstRound) {
        accountSectionState.value = 'ready'
      }
      lastAuthContextFetchedAtMs = Date.now()

      const parallelTasks: Array<Promise<void>> = []
      if (plan.syncLocalCounts || plan.syncRemoteStatus) {
        parallelTasks.push(
          refreshSyncStatus({
            includeRemote: plan.syncRemoteStatus,
            forceRemote: forceSubscription
          })
        )
      }
      if (plan.subscription) {
        parallelTasks.push(
          loadSubscriptionStatus({
            forceRefresh: forceSubscription,
            ...(options?.subscriptionForceReason
              ? { forceReason: options.subscriptionForceReason }
              : {}),
            ...(options?.subscriptionReconcile ? { reconcile: true } : {})
          })
        )
      }
      if (plan.vaultInventory) {
        parallelTasks.push(loadVaultInventoryCounts())
      }
      if (response.signedIn) {
        parallelTasks.push(refreshLoginMigrationGate())
        if (plan.hostedQuota) {
          parallelTasks.push(loadHostedQuota())
        }
        if (plan.accountDevices) {
          parallelTasks.push(loadAccountDevices())
        }
      } else {
        if (plan.hostedQuota) {
          parallelTasks.push(loadHostedQuota())
        }
        if (plan.accountDevices) {
          accountDevices.value = []
          accountDevicesState.value = 'ready'
          accountDevicesError.value = ''
        }
      }
      await Promise.all(parallelTasks)
    } catch {
      if (seq !== authContextReadSeq) {
        return
      }
      showToastError(t('settings_error_auth_state'))
      if (isFirstRound) {
        accountSectionState.value = 'error'
      }
    }
  }

  /**
   * 拉取正式账号设备列表（仅 account section；字段级失败可重试）。
   * 401 由 SW 收敛到 device_invalid；页面只展示错误、不自造清理。
   */
  async function loadAccountDevices(): Promise<void> {
    if (!sectionNeedsAccountDevices(activeSection.value)) {
      return
    }
    if (accountDevicesState.value !== 'ready') {
      accountDevicesState.value = 'loading'
    }
    accountDevicesError.value = ''
    try {
      const response = await listAccountDevices()
      if (!response.ok) {
        accountDevicesState.value = 'error'
        accountDevicesError.value = formatAccountDevicesError(response)
        // 正式会话 401：SW 已入队 device_invalid；会话 storage 变更再 settle，此处不清登录态
        return
      }
      accountDevices.value = response.devices
      accountDevicesState.value = 'ready'
    } catch {
      // 网络不确定：不清登录态
      accountDevicesState.value = 'error'
      accountDevicesError.value = formatAccountDevicesError({
        errorCode: 'ACCOUNT_DEVICES_FAILED',
        error: 'offline'
      })
    }
  }

  function startRenameAccountDevice(device: AccountDeviceListItem): void {
    accountDeviceRenameId.value = device.deviceId
    accountDeviceRenameDraft.value = device.name
    accountDeviceRenameError.value = ''
  }

  function cancelRenameAccountDevice(): void {
    accountDeviceRenameId.value = null
    accountDeviceRenameDraft.value = ''
    accountDeviceRenameError.value = ''
  }

  /** 有登录会话（含匿名试用）才可编辑称呼；未登录不假装已同步。 */
  const preferredNameEditable = computed(() => signedIn.value)

  /** 拉取账号称呼；未登录清空。代际失效有界重试 1 次；本机旧值不覆盖账号。 */
  async function loadPreferredName(): Promise<void> {
    if (!signedIn.value) {
      preferredName.value = ''
      return
    }
    try {
      const response = await fetchPreferredNameWithGenerationRetry({
        isStillEligible: () => signedIn.value === true
      })
      if (!response.ok) {
        // 保持现有缓存值；不装空成功
        return
      }
      preferredName.value = response.preferredName
    } catch {
      // 失败不覆盖已有展示
    }
  }

  /** 开始行内编辑称呼。 */
  function startEditPreferredName(): void {
    if (!preferredNameEditable.value || savingPreferredName.value) {
      return
    }
    preferredNameDraft.value = preferredName.value
    preferredNameError.value = ''
    preferredNameEditing.value = true
    void nextTick(() => {
      preferredNameInputRef.value?.focus()
      const el = preferredNameInputRef.value?.inputEl
      el?.select()
    })
  }

  /** 取消称呼编辑（Esc）；回滚草稿。 */
  function cancelEditPreferredName(): void {
    preferredNameEditing.value = false
    preferredNameDraft.value = preferredName.value
    preferredNameError.value = ''
  }

  /**
   * 保存称呼（空/纯空白 = 清空）。
   * pending 防重复；失败回滚展示旧值 + 诚实提示。
   */
  async function savePreferredName(): Promise<void> {
    if (!preferredNameEditable.value || savingPreferredName.value) {
      return
    }
    const previous = preferredName.value
    const draft = normalizePreferredName(preferredNameDraft.value)
    if (draft === previous) {
      preferredNameEditing.value = false
      preferredNameError.value = ''
      return
    }
    savingPreferredName.value = true
    preferredNameError.value = ''
    try {
      const response = await updatePreferredName({ preferredName: draft })
      if (!response.ok) {
        preferredName.value = previous
        preferredNameDraft.value = previous
        preferredNameEditing.value = false
        preferredNameError.value = ''
        showToastError(tAccountSyncError(response.errorCode))
        return
      }
      preferredName.value = response.preferredName
      preferredNameEditing.value = false
      preferredNameDraft.value = response.preferredName
    } catch {
      preferredName.value = previous
      preferredNameDraft.value = previous
      preferredNameEditing.value = false
      preferredNameError.value = ''
      showToastError(t('settings_error_update'))
    } finally {
      savingPreferredName.value = false
    }
  }

  /** 失焦自动保存。 */
  function onPreferredNameBlur(): void {
    if (!preferredNameEditing.value || savingPreferredName.value) {
      return
    }
    void savePreferredName()
  }

  /** 回车保存；Esc 取消。 */
  function onPreferredNameKeydown(event: KeyboardEvent): void {
    if (event.key === 'Enter') {
      event.preventDefault()
      void savePreferredName()
      return
    }
    if (event.key === 'Escape') {
      event.preventDefault()
      cancelEditPreferredName()
    }
  }

  /** 草稿输入：硬挡超长（maxlength 外再截断防御）。 */
  function onPreferredNameDraftInput(value: string): void {
    preferredNameDraft.value =
      value.length > PREFERRED_NAME_MAX_LENGTH ? value.slice(0, PREFERRED_NAME_MAX_LENGTH) : value
  }

  async function saveRenameAccountDevice(): Promise<void> {
    const deviceId = accountDeviceRenameId.value
    if (!deviceId || accountDevicesBusyId.value) return
    const name = accountDeviceRenameDraft.value.trim()
    if (!name || name.length > 64) {
      accountDeviceRenameError.value = t('settings_account_devices_name_invalid')
      return
    }
    accountDevicesBusyId.value = deviceId
    accountDeviceRenameError.value = ''
    try {
      const response = await renameAccountDevice({ deviceId, name })
      if (!response.ok) {
        accountDeviceRenameError.value =
          response.error === 'invalid_name'
            ? t('settings_account_devices_name_invalid')
            : formatAccountDevicesError(response)
        return
      }
      accountDevices.value = accountDevices.value.map(d =>
        d.deviceId === deviceId ? response.device : d
      )
      cancelRenameAccountDevice()
    } catch {
      accountDeviceRenameError.value = formatAccountDevicesError({
        errorCode: 'ACCOUNT_DEVICES_FAILED',
        error: 'offline'
      })
    } finally {
      accountDevicesBusyId.value = null
    }
  }

  function openRevokeDeviceDialog(device: AccountDeviceListItem): void {
    if (device.isCurrent) return
    pendingRevokeDevice.value = device
    revokeDeviceDialogOpen.value = true
  }

  function closeRevokeDeviceDialog(): void {
    revokeDeviceDialogOpen.value = false
    pendingRevokeDevice.value = null
  }

  async function confirmRevokeAccountDevice(): Promise<void> {
    const device = pendingRevokeDevice.value
    if (!device || accountDevicesBusyId.value) return
    accountDevicesBusyId.value = device.deviceId
    try {
      const response = await revokeAccountDevice({ deviceId: device.deviceId })
      if (!response.ok) {
        accountDevicesError.value = formatAccountDevicesError(response)
        return
      }
      accountDevices.value = accountDevices.value.filter(d => d.deviceId !== device.deviceId)
      closeRevokeDeviceDialog()
    } catch {
      accountDevicesError.value = formatAccountDevicesError({
        errorCode: 'ACCOUNT_DEVICES_FAILED',
        error: 'offline'
      })
    } finally {
      accountDevicesBusyId.value = null
    }
  }

  /** 管理套餐：调 portal-session 后由 SW 打开链接。 */
  async function openManagePlanPortal(): Promise<void> {
    if (managePlanBusy.value) return
    managePlanBusy.value = true
    managePlanError.value = ''
    try {
      const response = await createBillingPortalSession()
      if (!response.ok) {
        managePlanError.value = tAccountSyncError(response.errorCode)
        return
      }
      markAwaitingWebsiteReturn('portal')
    } catch {
      managePlanError.value = t('settings_usage_manage_plan_failed')
    } finally {
      managePlanBusy.value = false
    }
  }

  /** 加载订阅快照（仅门禁用 isPro；升级走定价页，管理走 portal）。 */
  async function loadSubscriptionStatus(
    options: {
      forceRefresh?: boolean
      forceReason?:
        | 'user_explicit_retry'
        | 'post_checkout_return'
        | 'billing_portal_return'
        | 'sensitive_gate_check'
        | 'auth_401_recovery'
        | 'mutation_reconcile'
      reconcile?: boolean
    } = {}
  ): Promise<void> {
    const forceRefresh = options.forceRefresh === true
    if (subscriptionState.value !== 'ready') {
      subscriptionState.value = 'loading'
    }
    try {
      let response = await fetchSubscriptionStatus(
        forceRefresh || options.forceReason || options.reconcile
          ? {
              ...(forceRefresh || options.reconcile ? { refresh: true } : {}),
              ...(options.forceReason ? { forceReason: options.forceReason } : {}),
              ...(options.reconcile ? { reconcile: true } : {})
            }
          : undefined
      )
      // 代际失效：仍登录时有界重试 1 次，防身份胶囊永久卡死
      if (
        !response.ok &&
        response.error === 'session_generation_invalidated' &&
        signedIn.value === true
      ) {
        response = await fetchSubscriptionStatus({
          refresh: true,
          forceReason: 'auth_401_recovery'
        })
      }
      if (!response.ok) {
        if (response.error === 'session_generation_invalidated') {
          // 重试仍失效：静默对齐最新快照，不弹错、不猜 Free
          void loadSyncContext()
          return
        }
        subscriptionState.value = 'error'
        showToastError(tAccountSyncError(response.errorCode))
        return
      }
      let snapshot = response.snapshot
      if (!forceRefresh && !isSubscriptionSnapshotFresh(snapshot)) {
        try {
          const refreshed = await fetchSubscriptionStatus({ refresh: true })
          if (refreshed.ok) {
            snapshot = refreshed.snapshot
          }
        } catch {
          // 强制刷新失败：保留本次已读快照
        }
      }
      subscriptionSnapshot.value = snapshot
      subscriptionIsPro.value = snapshot.isPro
      subscriptionKnown.value = true
      subscriptionState.value = 'ready'
    } catch {
      subscriptionState.value = 'error'
      showToastError(t('settings_error_subscription_status'))
    }
  }

  /** 从其它标签（如官网登录 / 结账 / portal）返回时刷新同步相关登录态。 */
  function refreshSyncContextOnVisible() {
    const snapshot = subscriptionSnapshot.value
    const subscriptionStale = !snapshot || !isSubscriptionSnapshotSoftFresh(snapshot)
    const authStale = isSoftFreshWindowExpired(
      lastAuthContextFetchedAtMs,
      AUTH_REVALIDATE_MIN_INTERVAL_MS
    )
    const awaitingReturn = awaitingWebsiteReturn.value
    // 普通切标签：仅当前账户相关分区且过期才刷；外跳返回强制
    const sectionAllows = Boolean(awaitingReturn) || sectionNeedsAuthContext(activeSection.value)
    const shouldRefresh =
      sectionAllows &&
      shouldRefreshSyncContextOnVisibility({
        documentVisible: document.visibilityState === 'visible',
        awaitingWebsiteReturn: awaitingReturn,
        authOrSubscriptionStale: authStale || subscriptionStale
      })
    if (!shouldRefresh) {
      return
    }
    if (
      shouldSkipVisibilitySyncRetry({
        awaitingWebsiteReturn: awaitingReturn,
        lastAttemptAtMs: lastVisibilitySyncAttemptAtMs
      })
    ) {
      return
    }
    const returnRefresh = resolveWebsiteReturnSubscriptionRefresh(awaitingReturn)
    awaitingWebsiteReturn.value = null
    lastVisibilitySyncAttemptAtMs = Date.now()
    // 外跳返回：透传 forceReason / reconcile；不再外加 then 二次 loadSubscriptionStatus
    void loadSyncContext({
      forceSubscription: returnRefresh.force,
      forceAuthContext: returnRefresh.force || sectionNeedsAuthContext(activeSection.value),
      ...(returnRefresh.forceReason ? { subscriptionForceReason: returnRefresh.forceReason } : {}),
      ...(returnRefresh.reconcile ? { subscriptionReconcile: true } : {})
    })
  }

  function handleDocumentVisibilityChange() {
    refreshCommandsIfReturnedFromShortcuts()
    refreshSyncContextOnVisible()
    if (document.visibilityState === 'visible' && activeSection.value === 'capture') {
      void loadChromeBookmarkImportStatus()
    }
  }

  async function handleSyncToggle(nextValue: boolean) {
    if (!signedIn.value) {
      showToastError(t('settings_sync_sign_in_required'))
      return
    }
    if (nextValue && !subscriptionIsPro.value) {
      showToastError(t('settings_error_sync_pro_required'))
      return
    }
    if (savingSync.value) {
      return
    }

    // 隐私未确认：不乐观翻转，先弹窗；确认后 executePrivacySyncEnable 再翻
    if (nextValue && !privacyNoticeAcked.value) {
      pendingSyncEnable.value = nextValue
      privacySyncEnablePrevious.value = syncEnabled.value
      confirmDialogError.value = ''
      privacySyncConsentChecked.value = false
      confirmDialogAction.value = 'privacy_sync'
      return
    }

    const previous = syncEnabled.value
    bumpSyncEnabledWriteEpoch()
    syncEnabled.value = nextValue
    savingSync.value = true
    try {
      const response = await setSyncEnabled(nextValue)
      if (!response.ok) {
        // 代际失效：静默对齐最新态，不弹错、不回滚乐观开关
        if (response.error === 'generation_invalidated') {
          void loadSyncContext()
          void loadSyncRuntime()
          return
        }
        bumpSyncEnabledWriteEpoch()
        syncEnabled.value = previous
        showToastError(tAccountSyncError(response.errorCode))
        return
      }
      syncEnabled.value = response.syncPrefs.enabled
      await refreshSyncStatus()
    } catch {
      // 消息 reject（SW 被杀等）：不盲目回滚，先以 SW 真值对齐开关
      try {
        await refreshSyncStatus()
      } catch {
        // refresh 失败仍提示；开关保持乐观值直至下次成功 refresh
      }
      showToastError(t('settings_error_sync_prefs'))
    } finally {
      savingSync.value = false
    }
  }

  /** 删除云端记忆（不动本机）。 */
  function handleDeleteCloudMemory() {
    if (!signedIn.value || dataWorking.value) {
      return
    }
    confirmDialogError.value = ''
    confirmDialogAction.value = 'delete_cloud'
  }

  async function executeDeleteCloudMemory(): Promise<boolean> {
    dataWorking.value = true
    dataError.value = ''
    try {
      const response = await deleteCloudMemory()
      if (!response.ok) {
        confirmDialogError.value = tAccountSyncError(response.errorCode)
        return false
      }
      showToastSuccess(t('settings_privacy_delete_cloud_done', [String(response.deletedItems)]))
      syncEnabled.value = false
      await refreshSyncStatus()
      return true
    } catch {
      confirmDialogError.value = t('settings_error_cloud_delete')
      return false
    } finally {
      dataWorking.value = false
    }
  }

  /** 打开删除账号确认弹窗。 */
  function openDeleteAccountDialog() {
    if (!signedIn.value || dataWorking.value || signingOut.value) {
      return
    }
    dataError.value = ''
    deleteAccountDialogOpen.value = true
  }

  function closeDeleteAccountDialog() {
    if (dataWorking.value) {
      return
    }
    deleteAccountDialogOpen.value = false
  }

  /** 删除账号：云 + Auth + 本机账号桶 + 退登。 */
  async function confirmDeleteAccount() {
    if (!signedIn.value || dataWorking.value || signingOut.value) {
      return
    }

    dataWorking.value = true
    dataError.value = ''
    try {
      const response = await deleteAccount()
      if (!response.ok) {
        dataError.value = tAccountSyncError(response.errorCode)
        return
      }
      deleteAccountDialogOpen.value = false
      showToastSuccess(
        t('settings_privacy_delete_account_done', [
          String(response.deletedItems),
          String(response.clearedLocalCount)
        ])
      )
      signedIn.value = false
      accountEmail.value = ''
      accountDisplayName.value = ''
      syncEnabled.value = false
      privacyNoticeAcked.value = false
      await refreshSyncStatus()
    } catch {
      dataError.value = t('settings_error_account_delete')
    } finally {
      dataWorking.value = false
    }
  }

  const confirmDialogOpen = computed(() => confirmDialogAction.value !== null)

  const confirmDialogTitle = computed(() => {
    switch (confirmDialogAction.value) {
      case 'clear_local':
        return t('settings_data_clear_device')
      case 'clear_recall_adaptation':
        return t('settings_data_clear_recall_adaptation')
      case 'delete_cloud':
        return t('settings_privacy_delete_cloud')
      case 'privacy_sync':
        return t('settings_sync_toggle')
      case 'delete_dual_thread_contributed':
        return t('settings_dual_thread_delete_contributed')
      case 'clear_behavior':
        return t('settings_behavior_clear_title')
      default:
        return ''
    }
  })

  const confirmDialogBody = computed(() => {
    switch (confirmDialogAction.value) {
      case 'clear_local':
        return signedIn.value
          ? t('settings_data_clear_device_confirm_signed_in')
          : t('settings_data_clear_device_confirm')
      case 'clear_recall_adaptation':
        return t('settings_data_clear_recall_adaptation_confirm')
      case 'delete_cloud':
        return t('settings_privacy_delete_cloud_confirm')
      case 'privacy_sync':
        return t('settings_privacy_sync_confirm')
      case 'delete_dual_thread_contributed':
        return t('settings_dual_thread_delete_contributed_confirm')
      case 'clear_behavior':
        return t('settings_behavior_clear_confirm')
      default:
        return ''
    }
  })

  const confirmDialogTone = computed<'default' | 'danger'>(() => {
    const action = confirmDialogAction.value
    return action === 'clear_local' ||
      action === 'clear_recall_adaptation' ||
      action === 'delete_cloud' ||
      action === 'delete_dual_thread_contributed' ||
      action === 'clear_behavior'
      ? 'danger'
      : 'default'
  })

  const confirmDialogLoading = computed(() => {
    switch (confirmDialogAction.value) {
      case 'clear_local':
      case 'clear_recall_adaptation':
      case 'delete_cloud':
        return dataWorking.value
      case 'privacy_sync':
        // 确认后立即关弹窗；进度改走开关禁用 + 状态行 icon，不在弹窗内 loading
        return false
      case 'delete_dual_thread_contributed':
        return dualThreadDeleteWorking.value
      case 'clear_behavior':
        return behaviorClearBusy.value
      default:
        return false
    }
  })

  /** privacy_sync 未勾选同意时禁用确认按钮；其它确认弹窗不限制 */
  const confirmDialogConfirmDisabled = computed(
    () => confirmDialogAction.value === 'privacy_sync' && !privacySyncConsentChecked.value
  )

  function closeConfirmDialog() {
    if (confirmDialogLoading.value) {
      return
    }
    confirmDialogAction.value = null
    confirmDialogError.value = ''
    pendingSyncEnable.value = null
    privacySyncConsentChecked.value = false
    pendingSignOutAfterSyncEnable.value = false
  }

  async function executePrivacySyncEnable(): Promise<boolean> {
    const nextValue = pendingSyncEnable.value
    if (nextValue === null) {
      return false
    }
    const continueSignOut = pendingSignOutAfterSyncEnable.value
    // 回滚基准=弹窗打开时捕获值，避免确认瞬间被晚到 refresh 污染
    const previous = privacySyncEnablePrevious.value

    savingSync.value = true
    try {
      const ack = await ackPrivacyNotice()
      if (!ack.ok) {
        // 弹窗已关：失败改 toast，不依赖弹窗内 error
        showToastError(tAccountSyncError(ack.errorCode))
        return false
      }
      privacyNoticeAcked.value = true
      imagePrivacyNoticeAcked.value = true

      // 确认后才乐观翻转并执行开启
      bumpSyncEnabledWriteEpoch()
      syncEnabled.value = nextValue
      const response = await setSyncEnabled(nextValue)
      if (!response.ok) {
        if (response.error === 'generation_invalidated') {
          // 代际失效：静默中止（pending 在 finally 清，避免旧同意链误触发退登）
          void loadSyncContext()
          void loadSyncRuntime()
          return true
        }
        bumpSyncEnabledWriteEpoch()
        syncEnabled.value = previous
        showToastError(tAccountSyncError(response.errorCode))
        return false
      }
      syncEnabled.value = response.syncPrefs.enabled
      await refreshSyncStatus()
      if (continueSignOut) {
        // 同意并开启后继续同步 + 退出（异步，不挡关确认弹窗）
        void flushSyncThenClearForSignOut()
      }
      return true
    } catch {
      try {
        await refreshSyncStatus()
      } catch {
        bumpSyncEnabledWriteEpoch()
        syncEnabled.value = previous
      }
      showToastError(t('settings_error_sync_prefs'))
      return false
    } finally {
      savingSync.value = false
      // 弹窗已先关：此处清 pending，避免失败后残留可误续跑
      pendingSyncEnable.value = null
      pendingSignOutAfterSyncEnable.value = false
    }
  }

  /** 同步区：仅补图片隐私 v7 确认（基础 v6 已有）；确认后立即踢图片上下行队列。 */
  async function confirmImagePrivacySync(): Promise<void> {
    if (!signedIn.value || !syncEnabled.value || savingImagePrivacyAck.value) {
      return
    }
    savingImagePrivacyAck.value = true
    try {
      const ack = await ackPrivacyNotice()
      if (!ack.ok) {
        showToastError(tAccountSyncError(ack.errorCode))
        return
      }
      privacyNoticeAcked.value = true
      imagePrivacyNoticeAcked.value = true
      try {
        await refreshSyncStatus()
      } catch {
        // ack 已落盘：重确认面应收起；计数晚到 refresh 补救
        void refreshSyncStatus()
      }
    } catch {
      showToastError(t('settings_error_privacy_ack'))
    } finally {
      savingImagePrivacyAck.value = false
    }
  }

  async function runConfirmDialog() {
    if (!confirmDialogAction.value || confirmDialogLoading.value) {
      return
    }
    // 第二道守卫：未勾选同意不得走 privacy_sync 开启路径
    if (confirmDialogAction.value === 'privacy_sync' && !privacySyncConsentChecked.value) {
      return
    }

    confirmDialogError.value = ''
    let ok = false
    switch (confirmDialogAction.value) {
      case 'clear_local':
        ok = await executeClearLocalMemory()
        break
      case 'clear_recall_adaptation':
        ok = await executeClearLocalRecallAdaptation()
        break
      case 'delete_cloud':
        ok = await executeDeleteCloudMemory()
        break
      case 'privacy_sync': {
        // 确认框只确认：立即关弹窗；ack + 开同步在后台继续（保留 pending 供 execute 读）
        confirmDialogAction.value = null
        privacySyncConsentChecked.value = false
        await executePrivacySyncEnable()
        // 已关弹窗；不再走 closeConfirmDialog（避免 loading 守卫与重复清场）
        return
      }
      case 'delete_dual_thread_contributed':
        ok = await executeDeleteDualThreadContributedSketches()
        break
      case 'clear_behavior':
        ok = await executeClearBehaviorHistory()
        break
      default:
        break
    }

    if (ok) {
      closeConfirmDialog()
    }
  }

  async function handleExportLocalMemory() {
    if (exportWorking.value || dataWorking.value || restoreWorking.value) {
      return
    }
    exportWorking.value = true
    try {
      // 页面侧直读 IDB 组装；禁止 sendMessage 回传含向量的全库
      const payload = await assembleCurrentOwnerLocalMemoryBackup()
      downloadLocalMemoryBackup({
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
      showToastSuccess(t('settings_privacy_export_done', [String(payload.items.length)]))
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

  /** 触发本地 Backup 恢复文件选择。 */
  function handlePickRestoreBackupFile(): void {
    if (restoreWorking.value || dataWorking.value || exportWorking.value) {
      return
    }
    restoreFileInputRef.value?.click()
  }

  /** 读取所选 Backup JSON 或退出保全 zip 并恢复（merge/upsert）。 */
  async function handleRestoreBackupFileSelected(event: Event): Promise<void> {
    const input = event.target
    if (!(input instanceof HTMLInputElement)) {
      return
    }
    const file = input.files?.[0]
    input.value = ''
    if (!file || restoreWorking.value) {
      return
    }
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
        showToastSuccess(
          t('settings_privacy_restore_done', [
            String(result.restoredItems),
            String(result.restoredNotes),
            String(skipped)
          ])
        )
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
        await Promise.all([refreshSyncStatus(), loadMemoryMediaUsage()])
        return
      }

      const content = await file.text()
      const response = await importLocalMemory({ content })
      if (!response.ok) {
        showToastError(tLocalMemoryImportError(response.errorCode))
        return
      }
      const skipped = response.skippedItems + response.skippedNotes
      showToastSuccess(
        t('settings_privacy_restore_done', [
          String(response.restoredItems),
          String(response.restoredNotes),
          String(skipped)
        ])
      )
      await Promise.all([refreshSyncStatus(), loadMemoryMediaUsage()])
    } catch (error) {
      if (error instanceof LocalMemoryImportError) {
        showToastError(tLocalMemoryImportError(error.errorCode))
      } else {
        showToastError(t('error_local_import_failed'))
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
  async function handleRunIncrementalSync() {
    if (!signedIn.value || !syncEnabled.value || runningIncrementalSync.value) {
      return
    }
    runningIncrementalSync.value = true
    try {
      const response = await runIncrementalMemorySync()
      if (!response.ok) {
        // 代际失效：静默重拉上下文，不把裸错误码拼进 Toast
        if (response.error === 'generation_invalidated') {
          void loadSyncContext()
          void loadSyncRuntime()
          return
        }
        if (response.error) {
          // 裸 error 只进日志；用户面只显映射句（文案标准：真实但不裸露）
          logger.warn('Settings', '立即同步失败 detail 未拼进 Toast', {
            errorCode: response.errorCode,
            error: response.error
          })
        }
        if (response.error === 'media_timeout') {
          showToastError(t('settings_sync_media_timeout_background'))
        } else if (response.error?.startsWith('media_')) {
          showToastError(t('settings_sync_media_incomplete'))
        } else {
          showToastError(tAccountSyncError(response.errorCode))
        }
        void loadSyncRuntime()
        return
      }
      // 0·0 说「已是最新」；有进出量只说「已同步」（计数留在日志/状态刷新，不进 Toast）
      const upToDate = response.pulled === 0 && response.pushed === 0
      showToastSuccess(upToDate ? t('settings_sync_now_up_to_date') : t('settings_sync_now_done'))
      await refreshSyncStatus()
    } catch {
      showToastError(
        readBrowserOnline()
          ? t('settings_error_sync_incremental')
          : t('settings_error_sync_incremental_offline')
      )
      void loadSyncRuntime()
    } finally {
      runningIncrementalSync.value = false
    }
  }

  /** 状态行 refresh icon：running 时无操作；否则等价立即同步。 */
  function handleSyncStatusRefreshClick() {
    if (syncIconSpinning.value) {
      return
    }
    void handleRunIncrementalSync()
  }

  /** 读 sync_runtime；首读失败不猜测值（known 保持 false）。 */
  async function loadSyncRuntime(): Promise<void> {
    const seq = ++syncRuntimeReadSeq
    try {
      const next = await getSyncRuntime()
      if (seq !== syncRuntimeReadSeq) {
        return
      }
      syncRuntime.value = next
      syncRuntimeKnown.value = true
    } catch (error) {
      // 未知态：文字位留空槽；过期读不改 known。须归因，禁止空 catch 漏全局。
      if (seq !== syncRuntimeReadSeq) {
        return
      }
      logger.warn('Settings', '读 sync_runtime 失败（保持未知态）', {
        errorName:
          error instanceof Error
            ? error.name
            : error && typeof error === 'object'
              ? 'Object'
              : typeof error
      })
    }
  }

  /** 退出成功后清 UI 身份残留（头像/邮箱等）。 */
  function applySignedOutUiState(): void {
    signedIn.value = false
    accountEmail.value = ''
    accountDisplayName.value = ''
    accountId.value = null
    preferredName.value = ''
    syncEnabled.value = false
    chromeBookmarkSyncEnabled.value = false
    syncLocalCount.value = 0
    syncAccountOwnerCount.value = 0
    syncLocalProfileOwnerCount.value = 0
    syncRemoteCount.value = 0
    pendingPushCount.value = 0
    localSyncableCount.value = 0
    localProfileSyncableCount.value = 0
    bookmarkNoteCount.value = 0
    localOnlyPreferenceCount.value = 0
    pendingPreferenceCount.value = 0
    pendingBookmarkNoteCount.value = 0
    localProfilePreferenceCount.value = 0
    localProfileBookmarkNoteCount.value = 0
    pendingImageCount.value = 0
    imagePrivacyBlockedImageCount.value = 0
    localProfileImageCount.value = 0
    unpreservableImageCount.value = 0
    imagePrivacyNoticeAcked.value = false
    readyImageCount.value = 0
    assetPreferenceMergeBlocked.value = false
    pushDeadLetterCount.value = 0
    hasClearableLocalResidue.value = false
    syncRuntime.value = { state: 'idle' }
    syncRuntimeKnown.value = true
    subscriptionIsPro.value = false
    subscriptionSnapshot.value = null
    subscriptionKnown.value = true
  }

  /**
   * 弹窗已关且无进行中操作时：账号区退出按钮 label / disabled 回到初始态。
   * 取消 / Esc / backdrop / 会话失效关窗等关闭路径统一收敛于此（不逐路径打补丁）。
   */
  function resetSignOutEntryIdle(): void {
    openingSignOut.value = false
    signOutError.value = ''
    signOutProgressLabel.value = ''
    signOutBusyAction.value = null
    signOutExportAwaitingSaveConfirm.value = false
    pendingSignOutAfterSyncEnable.value = false
  }

  async function openSignOutDialog() {
    signOutError.value = ''
    signOutProgressLabel.value = ''
    signOutBusyAction.value = null
    pendingSignOutAfterSyncEnable.value = false
    if (!signedIn.value) {
      return
    }
    // 打开中或退出中：防重复（须在首个 await 之前）
    if (openingSignOut.value || signingOut.value || signOutDialogBusy.value) {
      return
    }
    const generation = ++signOutOpenGeneration
    openingSignOut.value = true
    // 先开弹窗（loading 分支），取数期间禁用主操作；绝不猜测已同步
    signOutDialogOpen.value = true
    syncStatusKnown.value = false
    syncStatusState.value = 'loading'
    try {
      await loadSyncContext()
      // 关弹窗后取数完成：不得再改弹窗/ busy 态
      if (generation !== signOutOpenGeneration) {
        return
      }
      // loadSyncContext 后若已未登录（会话失效）→ 关弹窗并复位入口
      if (!signedIn.value) {
        signOutDialogOpen.value = false
        resetSignOutEntryIdle()
        return
      }
      // 等同步状态 settle（loadSyncContext 并行拉 sync；再强制 refresh 一次）
      if (!syncStatusKnown.value) {
        await refreshSyncStatus()
      }
      if (generation !== signOutOpenGeneration) {
        return
      }
      if (!subscriptionKnown.value) {
        await loadSubscriptionStatus()
      }
    } finally {
      // 仅本代仍有效时清 opening；若已 close 递增世代，入口已在复位点清过
      if (generation === signOutOpenGeneration) {
        openingSignOut.value = false
      }
    }
  }

  function closeSignOutDialog() {
    if (signingOut.value || signOutDialogBusy.value || exportWorking.value) {
      return
    }
    // 作废进行中的 openSignOutDialog 取数，再关窗并复位入口态
    signOutOpenGeneration += 1
    signOutDialogOpen.value = false
    resetSignOutEntryIdle()
  }

  /**
   * 清空本机后断开 session（用户主动退出唯一路径；失败可重试、幂等）。
   * @param retainBusyAction 同步/导出/仍然退出链路续清时保留触发钮单点，不改成 clear。
   */
  async function confirmSignOutClear(options?: { retainBusyAction?: boolean }): Promise<void> {
    if (signingOut.value || signOutDialogBusy.value) {
      return
    }
    if (!options?.retainBusyAction || !signOutBusyAction.value) {
      signOutBusyAction.value = 'clear'
    }
    signingOut.value = true
    signOutError.value = ''
    signOutProgressLabel.value = t('settings_account_signing_out')
    try {
      const response = await authSignOut('clear_local')
      if (!response.ok) {
        // 清空失败：保持已登录；明示未完成，禁止宣称资料完好
        signOutError.value = t('settings_sign_out_clear_incomplete')
        return
      }
      signOutDialogOpen.value = false
      signOutExportAwaitingSaveConfirm.value = false
      applySignedOutUiState()
      await refreshSyncStatus()
    } catch {
      signOutError.value = t('settings_sign_out_clear_incomplete')
    } finally {
      signingOut.value = false
      signOutProgressLabel.value = ''
      signOutBusyAction.value = null
    }
  }

  /** 仍然退出：跳过同步/导出，直接清空；busy 落在「仍然退出」钮。 */
  async function confirmSignOutAnyway(): Promise<void> {
    if (signingOut.value || signOutDialogBusy.value) {
      return
    }
    signOutBusyAction.value = 'anyway'
    await confirmSignOutClear({ retainBusyAction: true })
  }

  /**
   * 同步后退出：未开同步时先走隐私同意；同步失败不清空。
   * 成功且复查未同步为零后自动 clear_local。
   */
  async function runSignOutSyncThenClear(): Promise<void> {
    if (signingOut.value || signOutDialogBusy.value || !signedIn.value) {
      return
    }
    if (!subscriptionIsPro.value) {
      signOutError.value = t('settings_error_sync_pro_required')
      return
    }

    // 同步未开 → 复用既有隐私同意弹窗，不绕过
    if (!syncEnabled.value) {
      if (!privacyNoticeAcked.value) {
        pendingSignOutAfterSyncEnable.value = true
        pendingSyncEnable.value = true
        privacySyncEnablePrevious.value = syncEnabled.value
        confirmDialogError.value = ''
        privacySyncConsentChecked.value = false
        confirmDialogAction.value = 'privacy_sync'
        return
      }
      signOutBusyAction.value = 'sync'
      signOutDialogBusy.value = true
      signOutProgressLabel.value = t('settings_sign_out_syncing')
      signOutError.value = ''
      let enableOk = false
      try {
        const enabled = await setSyncEnabled(true)
        if (!enabled.ok) {
          if (enabled.error === 'generation_invalidated') {
            void loadSyncContext()
            void loadSyncRuntime()
            return
          }
          signOutError.value = tAccountSyncError(enabled.errorCode)
          return
        }
        syncEnabled.value = enabled.syncPrefs.enabled
        enableOk = true
      } catch {
        signOutError.value = t('settings_error_sync_prefs')
        return
      } finally {
        signOutDialogBusy.value = false
        if (!enableOk) {
          signOutProgressLabel.value = ''
          signOutBusyAction.value = null
        }
      }
      if (!enableOk) {
        return
      }
    }

    await flushSyncThenClearForSignOut()
  }

  /** 已开同步（或刚开启）后：增量同步 → 复查五类计数全零 → clear。 */
  async function flushSyncThenClearForSignOut(): Promise<void> {
    if (signingOut.value || signOutDialogBusy.value) {
      return
    }
    signOutBusyAction.value = 'sync'
    signOutDialogBusy.value = true
    signOutProgressLabel.value = t('settings_sign_out_syncing')
    signOutError.value = ''
    let okToClear = false
    try {
      const response = await runIncrementalMemorySync({ flushMediaUploadForSignOut: true })
      if (!response.ok) {
        if (response.error === 'generation_invalidated') {
          void loadSyncContext()
          void loadSyncRuntime()
          return
        }
        if (response.error === 'media_timeout') {
          signOutError.value = t('settings_sync_media_timeout_background')
        } else if (response.error?.startsWith('media_')) {
          signOutError.value = t('settings_sync_media_incomplete')
        } else {
          signOutError.value = tAccountSyncError(response.errorCode)
        }
        return
      }
      // 复查必须成功取到本机计数；失败则停留弹窗
      syncStatusKnown.value = false
      await refreshSyncStatus()
      if (!syncStatusKnown.value || syncStatusState.value === 'error') {
        signOutError.value = t('settings_sign_out_recheck_failed')
        return
      }
      // 复查须含 asset pending；任一非零不得清数据
      const stillUnpreserved =
        pendingPushCount.value > 0 ||
        pendingPreferenceCount.value > 0 ||
        pendingBookmarkNoteCount.value > 0 ||
        localProfileSyncableCount.value > 0 ||
        localProfilePreferenceCount.value > 0 ||
        localProfileBookmarkNoteCount.value > 0 ||
        pendingImageCount.value > 0 ||
        imagePrivacyBlockedImageCount.value > 0 ||
        localProfileImageCount.value > 0 ||
        unpreservableImageCount.value > 0
      if (stillUnpreserved) {
        signOutError.value = t('settings_sign_out_sync_failed')
        return
      }
      okToClear = true
    } catch {
      signOutError.value = t('settings_sign_out_sync_failed')
      return
    } finally {
      signOutDialogBusy.value = false
      if (!okToClear) {
        signOutProgressLabel.value = ''
        signOutBusyAction.value = null
      }
    }
    if (okToClear) {
      await confirmSignOutClear({ retainBusyAction: true })
    }
  }

  /** 导出后退出：先取保存 handle（保 user activation），再组装 zip 写入；取消/失败不清空。 */
  async function runSignOutExportThenClear(): Promise<void> {
    if (
      signingOut.value ||
      signOutDialogBusy.value ||
      exportWorking.value ||
      signOutExportAwaitingSaveConfirm.value
    ) {
      return
    }
    signOutBusyAction.value = 'export'
    exportWorking.value = true
    signOutProgressLabel.value = t('settings_sign_out_exporting')
    signOutError.value = ''
    let okToClear = false
    let awaitingSaveConfirm = false
    try {
      // 须在点击手势内先取 handle；大库组装不得抢在 picker 之前
      const filename = signOutPreservationZipFilename()
      const acquired = await acquireSaveFilePickerHandle({
        filename,
        mimeType: 'application/zip'
      })
      if (acquired.kind === 'cancelled') {
        signOutError.value = t('settings_sign_out_export_cancelled')
        return
      }
      if (acquired.kind === 'failed') {
        signOutError.value = t('settings_sign_out_export_failed')
        return
      }

      const packed = await assembleSignOutPreservationZip()

      if (acquired.kind === 'unavailable') {
        const downloadResult = triggerBinaryDownload({
          filename: packed.filename,
          bytes: packed.zipBytes,
          mimeType: 'application/zip'
        })
        if (downloadResult.kind === 'failed') {
          signOutError.value = t('settings_sign_out_export_failed')
          return
        }
        // 触发下载 ≠ 导出成功；等用户确认已保存
        signOutExportAwaitingSaveConfirm.value = true
        awaitingSaveConfirm = true
        signOutProgressLabel.value = ''
        return
      }

      const writeResult = await writeBytesToSaveFileHandle(acquired.handle, packed.zipBytes)
      if (writeResult.kind === 'cancelled') {
        signOutError.value = t('settings_sign_out_export_cancelled')
        return
      }
      if (writeResult.kind === 'failed') {
        signOutError.value = t('settings_sign_out_export_failed')
        return
      }
      // saved_via_picker：写完才继续清空
      okToClear = true
    } catch {
      signOutError.value = t('settings_sign_out_export_failed')
      return
    } finally {
      exportWorking.value = false
      if (!okToClear) {
        if (!awaitingSaveConfirm) {
          signOutProgressLabel.value = ''
          signOutBusyAction.value = null
        } else {
          // 等待「确认已保存」：释放 export busy，交由 clear 钮单点
          signOutBusyAction.value = null
        }
      }
    }
    if (okToClear) {
      await confirmSignOutClear({ retainBusyAction: true })
    }
  }

  /** 下载回退：用户确认已保存后继续清空。 */
  async function confirmSignOutExportSaved(): Promise<void> {
    if (!signOutExportAwaitingSaveConfirm.value || signingOut.value) {
      return
    }
    signOutExportAwaitingSaveConfirm.value = false
    signOutBusyAction.value = 'clear'
    await confirmSignOutClear({ retainBusyAction: true })
  }

  /** 下载回退：用户表示未保存 / 取消确认 → 停留弹窗、不清空。 */
  function dismissSignOutExportSaveConfirm(): void {
    if (signingOut.value) {
      return
    }
    signOutExportAwaitingSaveConfirm.value = false
    signOutError.value = t('settings_sign_out_export_cancelled')
  }

  /** 取消登录态 / 官网 UI 桥 / 称呼信封 storage 订阅。 */
  let stopWatchAuthSession: (() => void) | null = null
  let stopWatchPreferredName: (() => void) | null = null
  let stopWatchSyncRuntime: (() => void) | null = null

  /**
   * 深链 hash：
   * `#chrome-bookmark-sync` → 保存与导入；`#behavior-history-import` → 隐私与学习；
   * `#account-devices` → 账户设备区。
   */
  function scrollToSettingsHashTarget(): void {
    const raw = window.location.hash.replace(/^#/, '').trim()
    if (!raw) {
      return
    }
    if (raw === SETTINGS_HASH_CHROME_BOOKMARK_SYNC && activeSection.value !== 'capture') {
      activeSection.value = DEFAULT_SETTINGS_SECTION
    }
    if (raw === SETTINGS_HASH_BEHAVIOR_IMPORT && activeSection.value !== 'privacy') {
      activeSection.value = 'privacy'
    }
    if (raw === SETTINGS_HASH_ACCOUNT_DEVICES && activeSection.value !== 'account') {
      activeSection.value = 'account'
    }
    requestAnimationFrame(() => {
      const el = document.getElementById(raw)
      if (!el) {
        return
      }
      el.scrollIntoView({ block: 'center', behavior: resolveScrollBehavior('smooth') })
    })
  }

  function handleHashChange(): void {
    scrollToSettingsHashTarget()
  }

  /**
   * 本机快照首帧定鉴权拓扑（signed_in / signed_out / trial 位）：
   * 拓扑可定、字段有快照才填；GET_AUTH_STATE 不一致时明确更正。
   * 禁止等 SW 往返才挂登录行 / 设备区导致整块推挤。
   */
  async function hydrateAuthTopologyFromLocalSnapshot(): Promise<void> {
    try {
      const [deviceSession, trialSession, syncPrefs, privacyPrefs] = await Promise.all([
        getDeviceSession(),
        getTrialTokenSession(),
        getSyncPrefs(),
        getPrivacyPrefs()
      ])
      // 纯只读 page-snapshot；禁止 import account-context-service（会触发迁移写）
      const scopeKey = await resolvePageScopeKeyFromLocal()

      if (deviceSession) {
        signedIn.value = true
        authStateKnown.value = true
        accountId.value = deviceSession.userId
        // 有快照才填；空串不冒充「未设置」——留给 ready 缺省符
        const email = deviceSession.email?.trim() ?? ''
        const displayName = deviceSession.displayName?.trim() ?? ''
        if (email) {
          accountEmail.value = email
        }
        if (displayName) {
          accountDisplayName.value = displayName
        }
        const preferredRead = await readPageSnapshotEnvelope<PreferredNameSnapshot>({
          resourceKey: 'account.preferred_name',
          scopeKey
        })
        if (preferredRead.status !== 'unknown') {
          preferredName.value = normalizePreferredName(preferredRead.envelope.data.preferredName)
        } else {
          const contextRead = await readPageSnapshotEnvelope<AccountContextData>({
            resourceKey: 'account.context',
            scopeKey
          })
          if (
            contextRead.status !== 'unknown' &&
            contextRead.envelope.data.preferredName !== null &&
            contextRead.envelope.data.preferredName !== undefined
          ) {
            preferredName.value = normalizePreferredName(contextRead.envelope.data.preferredName)
          }
        }
        hasInstallTrialToken.value = false
      } else {
        signedIn.value = false
        authStateKnown.value = true
        hasInstallTrialToken.value = Boolean(trialSession?.trialToken)
        accountId.value = null
        accountEmail.value = ''
        accountDisplayName.value = ''
        preferredName.value = ''
      }

      syncEnabled.value = syncPrefs.enabled
      // 隐私确认从本机快照水合，首读返回前不误弹隐私窗
      privacyNoticeAcked.value = hasAckedBaseSyncPrivacy(privacyPrefs)
      imagePrivacyNoticeAcked.value = hasAckedImageSyncPrivacy(privacyPrefs)
      // 订阅首帧：scoped 信封；不再直读无 scope 校验的兼容键
      const subscriptionRead = await readPageSnapshotEnvelope<AccountContextSubscription>({
        resourceKey: 'account.subscription',
        scopeKey
      })
      if (subscriptionRead.status === 'fresh' || subscriptionRead.status === 'stale_ok') {
        const sub = subscriptionRead.envelope.data
        const snapshot = {
          isPro: sub.isPro,
          tier: sub.tier,
          status: sub.status,
          currentPeriodEnd: sub.currentPeriodEnd,
          cancelAtPeriodEnd: sub.cancelAtPeriodEnd,
          fetchedAt: new Date(subscriptionRead.envelope.fetchedAtMs).toISOString(),
          planId: sub.planId ?? null
        }
        subscriptionSnapshot.value = snapshot
        subscriptionIsPro.value = snapshot.isPro
        subscriptionKnown.value = true
        subscriptionState.value = 'ready'
      }
      // 本机拓扑已定 → 壳 ready，避免未进账户栏时一直 loading 挡档位
      if (authStateKnown.value && accountSectionState.value === 'loading') {
        accountSectionState.value = 'ready'
      }
    } catch {
      // 快照失败不挡主路径；仍等 loadSyncContext 更正
    }
  }

  /**
   * DEF-10：本机快照首帧定布尔拓扑（开关/折叠/提示段）。
   * 拓扑可定、不冒充远端；loadUserSettings 不一致时明确更正。
   * 禁止硬编码默认布尔导致提示段/折叠块异步插入推挤。
   */
  async function hydrateSettingsTogglesFromLocalSnapshot(): Promise<void> {
    try {
      const settings = await getUserSettings()
      selectionToolbarActions.value = sanitizeSelectionToolbarActions(
        settings.selectionToolbarActions ?? DEFAULT_SELECTION_TOOLBAR_ACTIONS
      ).actions
      selectionToolbarEnabled.value = deriveSelectionToolbarEnabled(selectionToolbarActions.value)
      voiceRecallOpenEnabled.value = settings.voiceRecallOpenEnabled
      captureEchoEnabled.value = settings.captureEchoEnabled
      voiceResultNotificationEnabled.value = settings.voiceResultNotificationEnabled
      chromeBookmarkSyncEnabled.value = settings.chromeBookmarkSyncEnabled
      aiFeaturesEnabled.value = settings.aiFeaturesEnabled
      contentExtractEnabled.value = settings.contentExtractEnabled
      linkStatusSweepEnabled.value = settings.linkStatusSweepEnabled
      mcpReadOnlyEnabled.value = settings.mcpReadOnlyEnabled
      recallOutcomePairSoftAdjustEnabled.value = settings.recallOutcomePairSoftAdjustEnabled
      dualThreadLocalLearningEnabled.value = settings.dualThreadLocalLearningEnabled
      dualThreadContributeAggregatesEnabled.value = settings.dualThreadContributeAggregatesEnabled
      behaviorHistoryEnabled.value = settings.behaviorHistoryEnabled
      logger.info('Settings', '设置布尔拓扑已本机定版', {
        chromeBookmarkSyncEnabled: chromeBookmarkSyncEnabled.value,
        aiFeaturesEnabled: aiFeaturesEnabled.value,
        dualThreadLocalLearningEnabled: dualThreadLocalLearningEnabled.value
      })
    } catch (error) {
      // 快照失败不挡主路径；仍等 loadUserSettings
      logger.warn('Settings', '设置布尔拓扑本机快照失败（保持默认）', { error })
    }
  }

  // 挂载前尽早读本机快照，缩短账户/同步拓扑空窗
  void hydrateAuthTopologyFromLocalSnapshot()
  void hydrateSettingsTogglesFromLocalSnapshot()

  /**
   * 他页 / SW 写入 `USER_SETTINGS_STORAGE_KEY` 时同步设置页开关与枚举。
   * 本页 saving 中不覆盖，避免与 in-flight 写盘竞态（与称呼草稿守卫同口径）。
   * 跨页可写入口：金库 / 新手书签 / clear_local 关同步等 — 见批次处置表。
   */
  function applyUserSettingsFromStorage(raw: unknown): void {
    let settings
    try {
      settings = parseUserSettings(raw)
    } catch {
      // 解析失败不改现值（与 Vault.handleUserSettingsStorageChanged 对齐）
      return
    }

    if (!savingSelectionToolbar.value && !savingSelectionToolbarActions.value) {
      selectionToolbarActions.value = sanitizeSelectionToolbarActions(
        settings.selectionToolbarActions
      ).actions
      selectionToolbarEnabled.value = deriveSelectionToolbarEnabled(selectionToolbarActions.value)
    }
    if (!savingVoiceRecallOpen.value) {
      voiceRecallOpenEnabled.value = settings.voiceRecallOpenEnabled
    }
    if (!savingCaptureEcho.value) {
      captureEchoEnabled.value = settings.captureEchoEnabled
    }
    if (!savingVoiceResultNotification.value) {
      voiceResultNotificationEnabled.value = settings.voiceResultNotificationEnabled
    }
    if (!savingChromeBookmarkSync.value) {
      const prevSync = chromeBookmarkSyncEnabled.value
      chromeBookmarkSyncEnabled.value = settings.chromeBookmarkSyncEnabled
      if (prevSync !== settings.chromeBookmarkSyncEnabled) {
        void loadChromeBookmarkImportStatus()
      }
    }
    if (!savingAiFeatures.value) {
      aiFeaturesEnabled.value = settings.aiFeaturesEnabled
    }
    if (!savingContentExtract.value) {
      contentExtractEnabled.value = settings.contentExtractEnabled
    }
    if (!savingLinkStatusSweep.value) {
      linkStatusSweepEnabled.value = settings.linkStatusSweepEnabled
    }
    if (!savingMcpReadOnly.value) {
      mcpReadOnlyEnabled.value = settings.mcpReadOnlyEnabled
    }
    if (!savingRecallOutcomeSoftAdjust.value) {
      recallOutcomePairSoftAdjustEnabled.value = settings.recallOutcomePairSoftAdjustEnabled
    }
    if (!savingDualThreadLocalLearning.value) {
      dualThreadLocalLearningEnabled.value = settings.dualThreadLocalLearningEnabled
    }
    if (!savingDualThreadContribute.value) {
      dualThreadContributeAggregatesEnabled.value = settings.dualThreadContributeAggregatesEnabled
    }
    if (!savingBehaviorHistory.value) {
      behaviorHistoryEnabled.value = settings.behaviorHistoryEnabled
    }
    if (!savingUiLocale.value) {
      uiLocalePreference.value = settings.uiLocalePreference
    }
    if (!savingColorMode.value) {
      colorModePreference.value = settings.colorModePreference
    }
    if (!savingAccent.value) {
      accentPreference.value = settings.accentPreference
    }
  }

  /**
   * local storage 变更：vault revision 重读 sync 计数；
   * USER_SETTINGS 同步开关/枚举；书签/行为导入键推送进度（替代 setInterval 轮询）。
   */
  function onSettingsStorageChanged(
    changes: Record<string, chrome.storage.StorageChange>,
    areaName: string
  ): void {
    if (areaName !== 'local') {
      return
    }
    if (Object.prototype.hasOwnProperty.call(changes, USER_SETTINGS_STORAGE_KEY)) {
      applyUserSettingsFromStorage(changes[USER_SETTINGS_STORAGE_KEY]?.newValue)
    }
    if (MEMORY_VAULT_REVISION_LOCAL_KEY in changes) {
      const plan = planSettingsSectionDataLoad({
        section: activeSection.value,
        remoteFetchedAtMs: lastRemoteSyncFetchedAtMs
      })
      if (plan.syncLocalCounts) {
        void refreshSyncStatus({ includeRemote: false })
      }
    }
    if (bookmarkImportListening && CHROME_BOOKMARK_IMPORT_STORAGE_KEY in changes) {
      const status = chromeBookmarkImportState.value?.status
      if (activeSection.value !== 'capture' || (status !== 'running' && status !== 'pending')) {
        stopBookmarkImportListening()
      }
      void loadChromeBookmarkImportStatus()
    }
    if (behaviorImportListening && BEHAVIOR_HISTORY_IMPORT_STORAGE_KEY in changes) {
      void refreshBehaviorImportStatus()
    }
  }

  onMounted(() => {
    // 全局本机设置；分区远端由 activeSection watch（immediate）门控
    void loadUserSettings()
    if (sectionNeedsCommands(activeSection.value)) {
      void loadCommands()
    }
    // 官网 handoff / 扩展内登出：先本机水合；账户相关分区才 settle 远端
    stopWatchAuthSession = watchAuthSessionStorage(() => {
      clearUnderstandingLayoutHint()
      void hydrateAuthTopologyFromLocalSnapshot()
      void loadSyncContext({ forceAuthContext: true })
    })
    // 称呼信封变更：他页写入时同步展示；编辑中 / 保存中不抢草稿
    stopWatchPreferredName = watchPreferredNameStorage(name => {
      if (preferredNameEditing.value || savingPreferredName.value) {
        return
      }
      preferredName.value = name
    })
    stopWatchSyncRuntime = watchSyncRuntimeStorage(() => {
      void loadSyncRuntime().catch(error => {
        logger.warn('Settings', 'watchSyncRuntime → loadSyncRuntime 未处理失败', {
          errorName:
            error instanceof Error
              ? error.name
              : error && typeof error === 'object'
                ? 'Object'
                : typeof error
        })
      })
    })
    void loadSyncRuntime()
    chrome.storage.onChanged.addListener(onSettingsStorageChanged)
    window.addEventListener('popstate', handlePopState)
    window.addEventListener('hashchange', handleHashChange)
    document.addEventListener('visibilitychange', handleDocumentVisibilityChange)
    // 首屏：等面板挂上再滚（capture 默认已选）
    void nextTick().then(() => {
      scrollToSettingsHashTarget()
    })
  })

  onUnmounted(() => {
    stopWatchAuthSession?.()
    stopWatchAuthSession = null
    stopWatchPreferredName?.()
    stopWatchPreferredName = null
    stopWatchSyncRuntime?.()
    stopWatchSyncRuntime = null
    chrome.storage.onChanged.removeListener(onSettingsStorageChanged)
    if (syncRuntimeStaleTimer != null) {
      clearTimeout(syncRuntimeStaleTimer)
      syncRuntimeStaleTimer = null
    }
    stopBookmarkImportListening()
    stopBehaviorImportListening()
    if (behaviorClearDoneTimer !== null) {
      clearTimeout(behaviorClearDoneTimer)
      behaviorClearDoneTimer = null
    }
    window.removeEventListener('popstate', handlePopState)
    window.removeEventListener('hashchange', handleHashChange)
    document.removeEventListener('visibilitychange', handleDocumentVisibilityChange)
  })

  return {
    accountDisplayName,
    preferredName,
    preferredNameEditable,
    preferredNameEditing,
    preferredNameDraft,
    preferredNameError,
    preferredNameInputRef,
    savingPreferredName,
    startEditPreferredName,
    cancelEditPreferredName,
    savePreferredName,
    onPreferredNameBlur,
    onPreferredNameKeydown,
    onPreferredNameDraftInput,
    accountEmail,
    accountDevices,
    accountDevicesState,
    accountDevicesError,
    accountDevicesBusyId,
    accountDeviceRenameId,
    accountDeviceRenameDraft,
    accountDeviceRenameError,
    revokeDeviceDialogOpen,
    pendingRevokeDevice,
    managePlanBusy,
    managePlanError,
    loadAccountDevices,
    startRenameAccountDevice,
    cancelRenameAccountDevice,
    saveRenameAccountDevice,
    openRevokeDeviceDialog,
    closeRevokeDeviceDialog,
    confirmRevokeAccountDevice,
    openManagePlanPortal,
    activeSection,
    activeSectionLabel,
    activeSectionTab,
    openSettingsSection,
    bookmarkInventoryCount,
    excerptInventoryCount,
    vaultInventoryState,
    vaultInventoryError,
    loadVaultInventoryCounts,
    aiFeaturesEnabled,
    contentExtractEnabled,
    contentExtractBeyondScanCapVisible,
    awaitingShortcutsReturn,
    markAwaitingWebsiteReturn,
    chromeBookmarkImportStatusCopy,
    chromeBookmarkImportStatusKind,
    chromeBookmarkImportProgressValue,
    chromeBookmarkSyncEnabled,
    linkStatusSweepEnabled,
    closeConfirmDialog,
    closeDeleteAccountDialog,
    closeSignOutDialog,
    commandRows,
    commands,
    commandsError,
    commandsState,
    confirmDeleteAccount,
    confirmDialogAction,
    confirmDialogBody,
    confirmDialogConfirmDisabled,
    confirmDialogError,
    confirmDialogLoading,
    confirmDialogOpen,
    confirmDialogTitle,
    confirmDialogTone,
    privacySyncConsentChecked,
    dataError,
    dataWorking,
    deleteAccountDialogOpen,
    executeClearLocalMemory,
    executeClearLocalRecallAdaptation,
    executeDeleteCloudMemory,
    executePrivacySyncEnable,
    exportWorking,
    restoreWorking,
    mediaUsageTotalBytes,
    mediaUsageBlobCount,
    mediaUsageSoftQuotaBytes,
    mediaUsageOverSoftQuota,
    mediaUsageState,
    mediaUsageClearWorking,
    loadMemoryMediaUsage,
    handleClearPagePreviewCache,
    handleAiFeaturesToggle,
    handleContentExtractToggle,
    handleLinkStatusSweepToggle,
    handleChromeBookmarkSyncToggle,
    handleBehaviorHistoryToggle,
    handleClearBehaviorHistory,
    handleClearLocalMemory,
    handleClearLocalRecallAdaptation,
    handleRecallOutcomePairSoftAdjustToggle,
    handleDeleteCloudMemory,
    handleDocumentVisibilityChange,
    handleExportLocalMemory,
    handleMcpReadOnlyToggle,
    handleDualThreadLocalLearningToggle,
    handleDualThreadContributeToggle,
    handleDeleteDualThreadContributedSketches,
    handleOpenShortcutsPage,
    handlePickRestoreBackupFile,
    handleRestoreBackupFileSelected,
    handlePopState,
    handleRunIncrementalSync,
    handleSignIn,
    handleSyncToggle,
    handleUiLocalePreferenceChange,
    handleColorModePreferenceChange,
    handleAccentPreferenceChange,
    hasCompletedInitialSectionSync,
    hostedQuotaError,
    hostedQuotaState,
    hostedQuotaLoading,
    hostedQuotaText,
    hostedQuotaUsed,
    hostedQuotaLimit,
    hostedQuotaDailyUsed,
    hostedQuotaDailyLimit,
    hostedQuotaResetsAt,
    accountSectionState,
    authStateKnown,
    identityState,
    hasInstallTrialToken,
    loadCommands,
    loadHostedQuota,
    syncStatusKnown,
    syncStatusState,
    syncStatusError,
    subscriptionKnown,
    subscriptionState,
    trialEmbedLimit,
    trialEmbedRemaining,
    trialLlmUsed,
    trialLlmLimit,
    trialLlmRemaining,
    loadSubscriptionStatus,
    loadSyncContext,
    loadUserSettings,
    mcpReadOnlyEnabled,
    recallOutcomePairSoftAdjustEnabled,
    dualThreadLocalLearningEnabled,
    dualThreadContributeAggregatesEnabled,
    dualThreadLearningSketch,
    dualThreadLearningLoading,
    dualThreadLearningError,
    loadDualThreadLearningStatus,
    dualThreadDeleteWorking,
    dualThreadDeleteError,
    dualThreadContributeDisabled,
    dualThreadContributeGateText,
    dualThreadLastContributionText,
    dualThreadLearningHasAttributions,
    openDeleteAccountDialog,
    openShortcutsError,
    openSignOutDialog,
    openingShortcuts,
    confirmSignOutClear,
    confirmSignOutAnyway,
    confirmSignOutExportSaved,
    dismissSignOutExportSaveConfirm,
    runSignOutSyncThenClear,
    runSignOutExportThenClear,
    pendingSyncEnable,
    privacyNoticeAcked,
    imagePrivacyNoticeAcked,
    showImagePrivacyReconfirm,
    confirmImagePrivacySync,
    savingImagePrivacyAck,
    faqUrl,
    pricingUrl,
    privacyPolicyUrl,
    supportUrl,
    restoreFileInputRef,
    refreshCommandsIfReturnedFromShortcuts,
    refreshSyncContextOnVisible,
    refreshSyncStatus,
    runConfirmDialog,
    runningIncrementalSync,
    savingAiFeatures,
    savingContentExtract,
    savingLinkStatusSweep,
    savingChromeBookmarkSync,
    behaviorHistoryEnabled,
    behaviorHistoryIntent,
    behaviorHistoryPermissionGranted,
    behaviorHistoryStatsCount,
    savingBehaviorHistory,
    behaviorImportBusy,
    behaviorClearBusy,
    behaviorClearDone,
    behaviorImportStatusCopy,
    showBehaviorImportProgress,
    syncStatusView,
    syncProgressPresentation,
    syncIconSpinning,
    syncRuntime,
    syncRuntimeKnown,
    syncLastCompletedAtLabel,
    handleSyncStatusRefreshClick,
    savingMcpReadOnly,
    savingRecallOutcomeSoftAdjust,
    savingDualThreadLocalLearning,
    savingDualThreadContribute,
    savingSelectionToolbar,
    savingSelectionToolbarActions,
    savingVoiceRecallOpen,
    savingSync,
    syncToggleDisabled,
    savingUiLocale,
    savingColorMode,
    savingAccent,
    selectionToolbarEnabled,
    selectionToolbarActions,
    selectionToolbarActionsDisabled,
    handleSelectionToolbarActionVisibility,
    handleSelectionToolbarActionToggle,
    handleSelectionToolbarActionsReorder,
    voiceRecallOpenEnabled,
    handleVoiceRecallOpenToggle,
    captureEchoEnabled,
    savingCaptureEcho,
    handleCaptureEchoToggle,
    voiceResultNotificationEnabled,
    savingVoiceResultNotification,
    handleVoiceResultNotificationToggle,
    /** 测试 / 对齐 Vault：USER_SETTINGS 外部写入时同步本页开关。 */
    onSettingsStorageChanged,
    uiLocalePreference,
    colorModePreference,
    accentPreference,
    settingsActiveTabId,
    settingsError,
    settingsPanelId,
    settingsSectionTabItems,
    settingsSectionTabsId,
    settingsState,
    dismissDeleteAfterExport,
    loginMigrationAction,
    loginMigrationBookmarkCount,
    loginMigrationDeleteAfterExportOpen,
    loginMigrationError,
    loginMigrationExcerptCount,
    loginMigrationLoading,
    loginMigrationOpen,
    loginMigrationRecommendedAction,
    runLoginMigrationDelete,
    runLoginMigrationExport,
    runLoginMigrationImport,
    signOutDialogBranch,
    signOutDialogBusy,
    signOutBusyAction,
    signOutDialogOpen,
    signOutError,
    signOutExportAwaitingSaveConfirm,
    signOutProgressLabel,
    signedIn,
    signingIn,
    signingOut,
    openingSignOut,
    subscriptionIsPro,
    subscriptionSnapshot,
    syncAccountOwnerCount,
    syncActiveSectionToUrl,
    syncEnabled,
    syncLocalCount,
    syncLocalProfileOwnerCount,
    syncRemoteCount,
    pendingPushCount,
    hasClearableLocalResidue,
    localSyncableCount,
    localProfileSyncableCount,
    bookmarkNoteCount,
    localOnlyPreferenceCount,
    pendingPreferenceCount,
    pendingBookmarkNoteCount,
    localProfilePreferenceCount,
    localProfileBookmarkNoteCount,
    pendingImageCount,
    imagePrivacyBlockedImageCount,
    localProfileImageCount,
    unpreservableImageCount,
    readyImageCount,
    assetPreferenceMergeBlocked,
    pushDeadLetterCount,
    termsOfServiceUrl,
    t
  }
}

export type SettingsPageController = ReturnType<typeof useSettingsPage>
