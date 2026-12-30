/**
 * Side Panel 页组装器（agent-friendly-p1d）：五域 composable + 生命周期接线。
 * 纯重构零行为；导出键面与拆分前兼容。
 */
import { computed, ref } from 'vue'
import { useAppToast } from '@/ui/use-app-toast'
import { useLoginMigrationDialog } from '@/pages/shared/use-login-migration-dialog'
import { t, getEffectiveUiLocale } from '@/infrastructure/i18n/t'
import { createAssistantTurn } from '@/pages/sidepanel/build-assistant-turn'
import type { ConversationTurn } from '@/pages/sidepanel/recall-conversation-types'
import type { RecallDialogState } from '@/core/recall/merge-recall-dialog-turn'
import { readBrowserOnline } from '@/infrastructure/browser/browser-online'
import { useSidepanelColdStart } from '@/pages/sidepanel/use-sidepanel-cold-start'
import { useSidepanelComposer } from '@/pages/sidepanel/use-sidepanel-composer'
import {
  useSidepanelIdentity,
  hydratePreferredNameInto
} from '@/pages/sidepanel/use-sidepanel-identity'
import { useSidepanelShellGeometry } from '@/pages/sidepanel/use-sidepanel-shell-geometry'
import { useSidepanelVoice } from '@/pages/sidepanel/use-sidepanel-voice'
import { useSidepanelRecall } from '@/pages/sidepanel/use-sidepanel-recall'
import { useSidepanelIdleEmpty } from '@/pages/sidepanel/use-sidepanel-idle-empty'
import { bindSidepanelPageLifecycle } from '@/pages/sidepanel/bind-sidepanel-page-lifecycle'
import { useSidepanelVaultSessionBadge } from '@/pages/sidepanel/use-sidepanel-vault-session-badge'
import type { RecallResult } from '@/core/recall/recall-result'

/** Side Panel 页状态与动作（从 SidePanel.vue 拆出；纯重构零行为）。 */
export function useSidePanelPage() {
  const loginMigration = useLoginMigrationDialog()
  const { error: showToastError, success: showToastSuccess } = useAppToast()

  const conversationTurns = ref<ConversationTurn[]>([])
  const dialogState = ref<RecallDialogState>({
    priorUserUtterances: [],
    accumulated: null,
    dismissedIds: [],
    conditions: []
  })
  const isRecallRefreshing = ref(false)
  const errorMessage = ref('')
  const preferredName = ref('')
  void hydratePreferredNameInto(preferredName)
  const isBrowserOnline = ref(readBrowserOnline())
  const showOfflineBanner = computed(() => !isBrowserOnline.value)

  const sidePanelUnmountedBox = { current: false }
  const autoSubmitPrefillClueBox: { current: (clueText: string) => void } = {
    current: () => {}
  }
  const commitSendTurnBox: {
    current: (trimmedClue: string, options?: { seedResult?: RecallResult }) => Promise<void>
  } = { current: async () => {} }

  const composer = useSidepanelComposer({
    conversationTurns,
    dialogState,
    showOfflineBanner
  })
  const voice = useSidepanelVoice({
    clue: composer.clue,
    clueInputRef: composer.clueInputRef,
    commitSendTurnBox
  })
  const coldStart = useSidepanelColdStart({
    clue: composer.clue,
    clueInputRef: composer.clueInputRef,
    preferredName,
    onAutoSubmitPrefill: clueText => {
      autoSubmitPrefillClueBox.current(clueText)
    }
  })
  const identity = useSidepanelIdentity({
    preferredName,
    signedIn: coldStart.signedIn,
    conversationTurns,
    showColdStartGate: coldStart.showColdStartGate,
    vaultState: coldStart.vaultState,
    showToastError,
    refreshLoginMigrationGate: loginMigration.refreshLoginMigrationGate,
    isSidePanelUnmounted: () => sidePanelUnmountedBox.current,
    hydratePreferredNameOnInit: false
  })
  const idleEmpty = useSidepanelIdleEmpty({
    vaultState: coldStart.vaultState,
    idleEmptyCopy: coldStart.idleEmptyCopy,
    probeMemoryVault: coldStart.probeMemoryVault
  })
  const geometry = useSidepanelShellGeometry({
    conversationTurns,
    isRecallRefreshing,
    isBrowserOnline,
    signOutRemapNotice: identity.signOutRemapNotice,
    showColdStartPostReleaseBanner: coldStart.showColdStartPostReleaseBanner,
    showToastError
  })
  const recall = useSidepanelRecall({
    conversationTurns,
    dialogState,
    isRecallRefreshing,
    errorMessage,
    clue: composer.clue,
    clueInputRef: composer.clueInputRef,
    lastSentClue: composer.lastSentClue,
    pageContextDomain: composer.pageContextDomain,
    pageContextExpanded: composer.pageContextExpanded,
    pageContextMode: composer.pageContextMode,
    recallSourceScope: composer.recallSourceScope,
    stickToBottom: geometry.stickToBottom,
    bookmarkFuel: coldStart.bookmarkFuel,
    bookmarkCount: coldStart.bookmarkCount,
    unsyncedBookmarkCount: coldStart.unsyncedBookmarkCount,
    signedIn: coldStart.signedIn,
    aiFeaturesEnabled: coldStart.aiFeaturesEnabled,
    vaultState: coldStart.vaultState,
    voiceOpenAutoOpenAfterResult: voice.voiceOpenAutoOpenAfterResult,
    clearVoiceRecallAutoFlags: voice.clearVoiceRecallAutoFlags,
    bumpHandoffConsumerGeneration: voice.bumpHandoffConsumerGeneration,
    portraitPanelRef: geometry.portraitPanelRef,
    refreshPageContextDomain: composer.refreshPageContextDomain,
    resetComposerSessionFields: composer.resetComposerSessionFields,
    dismissFirstDataEncouragement: coldStart.dismissFirstDataEncouragement,
    probeMemoryVault: coldStart.probeMemoryVault,
    showToastSuccess,
    autoSubmitPrefillClueBox
  })
  commitSendTurnBox.current = recall.commitSendTurn

  const vaultBadge = useSidepanelVaultSessionBadge()

  bindSidepanelPageLifecycle({
    sidePanelUnmountedBox,
    isBrowserOnline,
    preferredName,
    showToastSuccess,
    coldStart,
    identity,
    composer,
    voice,
    geometry,
    recall,
    vaultBadge,
    refreshEmptyVaultCloudSync: idleEmpty.refreshEmptyVaultCloudSync
  })

  return {
    ...loginMigration,
    ...voice,
    ...coldStart,
    ...identity,
    ...idleEmpty,
    ...geometry,
    ...composer,
    ...recall,
    ...vaultBadge,
    isRecallRefreshing,
    errorMessage,
    conversationTurns,
    dialogState,
    showToastError,
    showToastSuccess,
    t,
    getEffectiveUiLocale,
    createAssistantTurn
  }
}
