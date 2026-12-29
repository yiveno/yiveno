/** 设置页状态 A：分区 / 开关 / 配额试用位（纯重构）。 */
import { ref } from 'vue'
import {
  DEFAULT_SELECTION_TOOLBAR_ACTIONS,
  type SelectionToolbarActionConfig
} from '@/core/settings/selection-toolbar-actions'
import type { ExtensionCommandInfo } from '@/core/messaging/commands-messages'
import type { UiLocalePreference } from '@/core/i18n/ui-locale'
import type { AccentPreference } from '@/core/settings/accent-preference'
import type { ColorModePreference } from '@/core/settings/color-mode'
import type { InterfaceAnimationPreference } from '@/core/settings/interface-animation'
import {
  parseSettingsSectionFromLocationSearch,
  type SettingsSectionId
} from '@/core/settings/settings-sections'
import type { DualThreadAggregateSketch } from '@/core/recall/dual-thread/dual-thread-aggregate'
import { type DualThreadSketchUploadState } from '@/core/recall/dual-thread/dual-thread-consent'
import { type BehaviorHistoryImportState } from '@/core/behavior/behavior-history-import-state'
import { type AwaitingWebsiteReturnKind } from '@/pages/settings/settings-visibility-refresh'
import type { SettingsLoadState } from '@/pages/settings/use-settings-page-state-types'

export function useSettingsPageStateA() {
  /** 启动时从 URL 解析当前分区。 */
  const activeSection = ref<SettingsSectionId>(
    parseSettingsSectionFromLocationSearch(window.location.search)
  )

  /** 首屏 URL 同步用 replace，避免多占一条 history。 */
  const hasCompletedInitialSectionSync = ref(false)
  /** popstate 恢复分区时跳过写 history，防止与浏览器栈冲突。 */
  const syncingFromPopstateCell = { value: false }

  const commands = ref<ExtensionCommandInfo[]>([])
  const commandsState = ref<SettingsLoadState>('loading')
  const commandsError = ref('')
  const openingShortcuts = ref(false)
  const openShortcutsError = ref('')
  /** 已打开原生快捷键页，待用户返回后静默刷新绑定。 */
  const awaitingShortcutsReturn = ref(false)
  /** 已外跳官网（登录 / 升级 / portal），待回焦刷新鉴权与订阅。 */
  const awaitingWebsiteReturn = ref<AwaitingWebsiteReturnKind | null>(null)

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
  const selectionAutoTitleEnabled = ref(true)
  const savingSelectionAutoTitle = ref(false)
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
  const interfaceAnimationPreference = ref<InterfaceAnimationPreference>('system')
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
  const behaviorImportListeningCell = { value: false }
  const behaviorClearDoneTimerCell: { value: ReturnType<typeof setTimeout> | null } = {
    value: null
  }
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
  const savingInterfaceAnimation = ref(false)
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

  return {
    activeSection,
    hasCompletedInitialSectionSync,
    syncingFromPopstateCell,
    commands,
    commandsState,
    commandsError,
    openingShortcuts,
    openShortcutsError,
    awaitingShortcutsReturn,
    awaitingWebsiteReturn,
    markAwaitingWebsiteReturn,
    selectionToolbarEnabled,
    selectionToolbarActions,
    selectionAutoTitleEnabled,
    savingSelectionAutoTitle,
    voiceRecallOpenEnabled,
    savingVoiceRecallOpen,
    captureEchoEnabled,
    savingCaptureEcho,
    voiceResultNotificationEnabled,
    savingVoiceResultNotification,
    chromeBookmarkSyncEnabled,
    bookmarkInventoryCount,
    excerptInventoryCount,
    vaultInventoryState,
    vaultInventoryError,
    aiFeaturesEnabled,
    contentExtractEnabled,
    contentExtractBeyondScanCapVisible,
    linkStatusSweepEnabled,
    mcpReadOnlyEnabled,
    recallOutcomePairSoftAdjustEnabled,
    dualThreadLocalLearningEnabled,
    dualThreadContributeAggregatesEnabled,
    dualThreadLearningSketch,
    dualThreadUploadState,
    dualThreadLearningLoading,
    dualThreadLearningError,
    dualThreadDeleteWorking,
    dualThreadDeleteError,
    uiLocalePreference,
    colorModePreference,
    accentPreference,
    interfaceAnimationPreference,
    settingsState,
    settingsError,
    savingSelectionToolbar,
    savingSelectionToolbarActions,
    savingChromeBookmarkSync,
    behaviorImportState,
    behaviorHistoryEnabled,
    behaviorHistoryIntent,
    behaviorHistoryPermissionGranted,
    behaviorHistoryStatsCount,
    savingBehaviorHistory,
    behaviorImportBusy,
    behaviorClearBusy,
    behaviorClearDone,
    behaviorImportListeningCell,
    behaviorClearDoneTimerCell,
    savingAiFeatures,
    savingContentExtract,
    savingLinkStatusSweep,
    savingMcpReadOnly,
    savingRecallOutcomeSoftAdjust,
    savingDualThreadLocalLearning,
    savingDualThreadContribute,
    savingUiLocale,
    savingColorMode,
    savingAccent,
    savingInterfaceAnimation,
    hostedQuotaLoading,
    hostedQuotaState,
    hostedQuotaText,
    hostedQuotaError,
    hostedQuotaUsed,
    hostedQuotaLimit,
    hostedQuotaDailyUsed,
    hostedQuotaDailyLimit,
    hostedQuotaResetsAt,
    trialLlmUsed,
    trialLlmRemaining,
    trialLlmLimit,
    trialEmbedRemaining,
    trialEmbedLimit
  }
}
