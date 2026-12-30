/** 设置页状态 B：账号 / 同步计数 / 确认弹窗（纯重构）。 */
import { computed, ref } from 'vue'
import type { AccountDeviceListItem } from '@/core/messaging/account-sync-messages'
import { resolveAccountIdentityState } from '@/core/identity/account-identity-state'
import type { SubscriptionSnapshot } from '@/core/identity/subscription-snapshot'
import { type ChromeBookmarkImportState } from '@/core/memory/chrome-bookmark-import-state'
import type { ImportErrorCode } from '@/core/messaging/import-messages'
import { getWebsiteBaseUrl } from '@/infrastructure/browser/website-page'
import { useLoginMigrationDialog } from '@/pages/shared/use-login-migration-dialog'
import {
  resolveSignOutDialogBranch,
  type SignOutDialogBranch
} from '@/pages/settings/resolve-sign-out-dialog-branch'
import { type SyncRuntime } from '@/core/identity/sync-runtime'
import type { SettingsLoadState } from '@/pages/settings/use-settings-page-state-types'

export function useSettingsPageStateB() {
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
  /** 吊销设备确认弹窗专用错误；禁止透传到列表区 accountDevicesError。 */
  const revokeDeviceError = ref('')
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
  const syncRuntimeReadSeqCell = {
    get value() {
      return syncRuntimeReadSeq
    },
    set value(v: number) {
      syncRuntimeReadSeq = v
    }
  }

  /** 最近一次 sync.remote_status 成功拉取的墙钟；缺省视为过期。 */
  let lastRemoteSyncFetchedAtMs: number | null = null
  /** 最近一次 loadSyncContext 成功 settle 的墙钟；缺省视为过期。 */
  let lastAuthContextFetchedAtMs: number | null = null
  /** 最近一次可见性触发全量刷新尝试的墙钟（冷却用）。 */
  let lastVisibilitySyncAttemptAtMs: number | null = null

  const syncRuntimeStaleTimerCell: { value: ReturnType<typeof setTimeout> | null } = {
    value: null
  }
  const syncStatusReadSeqCell = {
    get value() {
      return syncStatusReadSeq
    },
    set value(v: number) {
      syncStatusReadSeq = v
    }
  }
  const authContextReadSeqCell = {
    get value() {
      return authContextReadSeq
    },
    set value(v: number) {
      authContextReadSeq = v
    }
  }
  const lastRemoteSyncFetchedAtMsCell = {
    get value() {
      return lastRemoteSyncFetchedAtMs
    },
    set value(v: number | null) {
      lastRemoteSyncFetchedAtMs = v
    }
  }
  const lastAuthContextFetchedAtMsCell = {
    get value() {
      return lastAuthContextFetchedAtMs
    },
    set value(v: number | null) {
      lastAuthContextFetchedAtMs = v
    }
  }
  const lastVisibilitySyncAttemptAtMsCell = {
    get value() {
      return lastVisibilitySyncAttemptAtMs
    },
    set value(v: number | null) {
      lastVisibilitySyncAttemptAtMs = v
    }
  }
  const syncEnabledWriteEpochCell = {
    get value() {
      return syncEnabledWriteEpoch
    },
    set value(v: number) {
      syncEnabledWriteEpoch = v
    }
  }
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
  const bookmarkImportListeningCell = { value: false }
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
  /** 死信条目定位样本（首个 id；供文案 $2） */
  const pushDeadLetterSampleId = ref('')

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

  return {
    signedIn,
    authStateKnown,
    accountSectionState,
    syncStatusKnown,
    syncStatusState,
    syncStatusError,
    subscriptionKnown,
    subscriptionState,
    accountEmail,
    accountDisplayName,
    preferredName,
    preferredNameEditing,
    preferredNameDraft,
    preferredNameError,
    savingPreferredName,
    preferredNameInputRef,
    hasInstallTrialToken,
    accountId,
    subscriptionIsPro,
    subscriptionSnapshot,
    accountDevices,
    accountDevicesState,
    accountDevicesError,
    accountDevicesBusyId,
    accountDeviceRenameId,
    accountDeviceRenameDraft,
    accountDeviceRenameError,
    revokeDeviceDialogOpen,
    revokeDeviceError,
    pendingRevokeDevice,
    managePlanBusy,
    managePlanError,
    identityState,
    syncEnabled,
    syncLocalCount,
    syncAccountOwnerCount,
    syncLocalProfileOwnerCount,
    syncRemoteCount,
    pendingPushCount,
    hasClearableLocalResidue,
    localSyncableCount,
    localProfileSyncableCount,
    savingSync,
    syncToggleDisabled,
    runningIncrementalSync,
    syncRuntime,
    syncRuntimeKnown,
    syncRuntimeStaleTick,
    privacyNoticeAcked,
    imagePrivacyNoticeAcked,
    savingImagePrivacyAck,
    privacySyncEnablePrevious,
    syncStatusReadSeq,
    syncRuntimeReadSeq,
    syncRuntimeReadSeqCell,
    syncRuntimeStaleTimerCell,
    syncStatusReadSeqCell,
    authContextReadSeqCell,
    lastRemoteSyncFetchedAtMs,
    lastAuthContextFetchedAtMs,
    lastVisibilitySyncAttemptAtMs,
    lastRemoteSyncFetchedAtMsCell,
    lastAuthContextFetchedAtMsCell,
    lastVisibilitySyncAttemptAtMsCell,
    syncEnabledWriteEpochCell,
    authContextReadSeq,
    syncEnabledWriteEpoch,
    bumpSyncEnabledWriteEpoch,
    dataWorking,
    dataError,
    exportWorking,
    mediaUsageTotalBytes,
    mediaUsageBlobCount,
    mediaUsageSoftQuotaBytes,
    mediaUsageOverSoftQuota,
    mediaUsageState,
    mediaUsageClearWorking,
    chromeBookmarkImportState,
    chromeBookmarkImportQueryFailed,
    chromeBookmarkImportErrorCode,
    bookmarkImportListeningCell,
    signingIn,
    restoreWorking,
    restoreFileInputRef,
    websiteBaseUrl,
    privacyPolicyUrl,
    termsOfServiceUrl,
    pricingUrl,
    faqUrl,
    supportUrl,
    signOutDialogOpen,
    signOutDialogBusy,
    signOutProgressLabel,
    signOutBusyAction,
    pendingSignOutAfterSyncEnable,
    deleteAccountDialogOpen,
    confirmDialogAction,
    confirmDialogError,
    privacySyncConsentChecked,
    pendingSyncEnable,
    signingOut,
    openingSignOut,
    signOutError,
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
    pushDeadLetterSampleId,
    signOutDialogBranch,
    showImagePrivacyReconfirm,
    signOutExportAwaitingSaveConfirm,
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
