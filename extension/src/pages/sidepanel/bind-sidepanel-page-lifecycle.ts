/**
 * Side Panel 组装器生命周期接线（mount/unmount / storage / 可见性）。
 * 从 use-sidepanel-page 抽出以压组装器行数；零行为。
 */
import { nextTick, onMounted, onUnmounted, watch, type ComputedRef, type Ref } from 'vue'
import { TURNSTILE_CAPTCHA_STATE_STORAGE_KEY } from '@/core/identity/turnstile-captcha-state'
import { DEVICE_SESSION_STORAGE_KEY } from '@/core/identity/device-session'
import { isDeviceSessionNewValuePresent } from '@/core/identity/device-session-presence'
import { watchAuthSessionStorage } from '@/infrastructure/auth/watch-auth-session-storage'
import { watchPreferredNameStorage } from '@/infrastructure/data-service/watch-preferred-name-storage'
import { clearClueUrlChipTitleCache } from '@/pages/sidepanel/composer/enrich-clue-url-chips'
import { scheduleSidePanelAuthSessionReprobe } from '@/pages/sidepanel/sidepanel-auth-session-reprobe'
import { consumeRecallPrefillWithRetry } from '@/infrastructure/storage/first-recall-onboarding-storage'
import {
  ensureTrialTokenBackground,
  maybeUploadDualThreadSketch
} from '@/infrastructure/messaging/background-client'
import { subscribeBrowserOnline } from '@/infrastructure/browser/browser-online'
import { subscribeGettingStartedTabOpen } from '@/infrastructure/browser/subscribe-getting-started-tab-open'
import { t } from '@/infrastructure/i18n/t'

export type SidepanelLifecycleParts = {
  sidePanelUnmountedBox: { current: boolean }
  isBrowserOnline: Ref<boolean>
  preferredName: Ref<string>
  showToastSuccess: (message: string) => void
  coldStart: {
    showColdStartGate: ComputedRef<boolean> | Ref<boolean>
    handleRecallPrefillStorageChanged: (
      changes: Record<string, chrome.storage.StorageChange>,
      areaName: string
    ) => void
    handleVaultMembershipStorageChanged: (
      changes: Record<string, chrome.storage.StorageChange>,
      areaName: string
    ) => void
    loadFirstSaveState: () => void | Promise<void>
    refreshGettingStartedTabOpen: () => void | Promise<void>
    refreshBookmarkSyncSetting: () => void | Promise<void>
    refreshBookmarkImportSkipped: () => void | Promise<void>
    probeMemoryVault: () => void | Promise<void>
    applyRecallPrefillClue: (clue: string, opts: { autoSubmit?: boolean }) => void
    startImportPolling: () => void
    startColdStartPolling: () => void
    stopImportPolling: () => void
    stopColdStartPolling: () => void
    clearColdStartPostReleaseBannerExpiry: () => void
    hydrateColdStartPostReleaseDismissed: () => void | Promise<void>
  }
  identity: {
    loadGreetingIdentity: () => Promise<void>
    hydratePreferredNameFromLocalSnapshot: () => Promise<void>
    loadPreferredName: () => Promise<void>
    clearCaptchaRetryTimer: () => void
    trialTokenPending: { value: boolean }
    turnstileCaptchaRetryNeeded: { value: boolean }
    ensureTrialBackgroundOnce: { value: boolean }
  }
  composer: {
    clueInputRef: { value: { focus?: () => void } | null }
    refreshPageContextDomain: () => Promise<void>
    detachPageContextTabListeners: () => void
  }
  voice: {
    handleVoiceRecallHandoffStorageChanged: (
      changes: Record<string, chrome.storage.StorageChange>,
      areaName: string
    ) => void
    /** 带窗口归属消费；非本窗不串台 */
    consumeAndApplyVoiceRecallHandoff: () => Promise<boolean>
  }
  geometry: {
    syncBrowserOnlineFromEnvironment: () => void
  }
  recall: {
    handleRecallVisibleProgressPush: (message: unknown) => void
    handleRecallSaneFusionUpdatePush: (message: unknown) => void
    clearRecallVisibleProgressUi: () => void
    handlePanelCloseOutcome: () => Promise<void>
    recallTelemetry: { clearActiveTask: () => void }
    bumpRecallRequestIdOnUnmount: () => void
  }
  vaultBadge: {
    handleExcerptCaptureSucceededPush: (message: unknown) => void
    clearVaultSessionSaveCount: () => void
  }
  refreshEmptyVaultCloudSync: () => void | Promise<void>
}

/** 注册 Side Panel mount/unmount 与 storage / 可见性订阅。 */
export function bindSidepanelPageLifecycle(parts: SidepanelLifecycleParts): void {
  const {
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
    refreshEmptyVaultCloudSync
  } = parts

  function handleSidePanelStorageChanged(
    changes: Record<string, chrome.storage.StorageChange>,
    areaName: string
  ): void {
    coldStart.handleRecallPrefillStorageChanged(changes, areaName)
    coldStart.handleVaultMembershipStorageChanged(changes, areaName)
    voice.handleVoiceRecallHandoffStorageChanged(changes, areaName)
    if (areaName === 'local' && TURNSTILE_CAPTCHA_STATE_STORAGE_KEY in changes) {
      void identity.loadGreetingIdentity()
    }
    if (areaName === 'local' && DEVICE_SESSION_STORAGE_KEY in changes) {
      const nextSession = changes[DEVICE_SESSION_STORAGE_KEY]?.newValue
      if (!isDeviceSessionNewValuePresent(nextSession)) {
        preferredName.value = ''
        return
      }
      void identity.hydratePreferredNameFromLocalSnapshot().then(() => {
        void identity.loadPreferredName()
      })
    }
  }

  function handleSidePanelVisibilityChange(): void {
    if (document.visibilityState !== 'visible') {
      return
    }
    void coldStart.loadFirstSaveState()
    void coldStart.refreshGettingStartedTabOpen()
    void (async () => {
      await identity.loadGreetingIdentity()
      await identity.hydratePreferredNameFromLocalSnapshot()
      void identity.loadPreferredName()
    })()
    void composer.refreshPageContextDomain()
    void coldStart.refreshBookmarkSyncSetting()
    void coldStart.refreshBookmarkImportSkipped()
    void coldStart.probeMemoryVault()
  }

  watch(coldStart.showColdStartGate, (blocked, wasBlocked) => {
    if (wasBlocked && !blocked) {
      void nextTick(() => {
        composer.clueInputRef.value?.focus?.()
      })
    }
  })

  let stopWatchAuthSession: (() => void) | null = null
  let stopWatchPreferredName: (() => void) | null = null
  let stopBrowserOnline: (() => void) | null = null
  let stopGettingStartedTabOpen: (() => void) | null = null

  onMounted(() => {
    sidePanelUnmountedBox.current = false
    chrome.runtime.onMessage.addListener(recall.handleRecallVisibleProgressPush)
    chrome.runtime.onMessage.addListener(recall.handleRecallSaneFusionUpdatePush)
    chrome.runtime.onMessage.addListener(vaultBadge.handleExcerptCaptureSucceededPush)
    chrome.storage.onChanged.addListener(handleSidePanelStorageChanged)
    geometry.syncBrowserOnlineFromEnvironment()
    stopBrowserOnline = subscribeBrowserOnline(online => {
      const wasOnline = isBrowserOnline.value
      isBrowserOnline.value = online
      if (!wasOnline && online) {
        showToastSuccess(t('sidepanel_back_online'))
      }
    })
    void nextTick(() => {
      if (coldStart.showColdStartGate.value) {
        return
      }
      composer.clueInputRef.value?.focus?.()
    })
    void maybeUploadDualThreadSketch().catch(() => {})
    void (async () => {
      await identity.hydratePreferredNameFromLocalSnapshot()
      await identity.loadGreetingIdentity()
      void identity.loadPreferredName()
      if (
        (identity.trialTokenPending.value || identity.turnstileCaptchaRetryNeeded.value) &&
        !identity.ensureTrialBackgroundOnce.value
      ) {
        identity.ensureTrialBackgroundOnce.value = true
        void ensureTrialTokenBackground().catch(() => {})
      }
    })()
    stopWatchAuthSession = watchAuthSessionStorage(() => {
      scheduleSidePanelAuthSessionReprobe({
        clearClueUrlChipTitleCache,
        loadGreetingIdentity: identity.loadGreetingIdentity,
        loadPreferredName: () => {
          void identity.loadPreferredName()
        },
        probeMemoryVault: coldStart.probeMemoryVault,
        refreshEmptyVaultCloudSync
      })
    })
    stopWatchPreferredName = watchPreferredNameStorage(name => {
      preferredName.value = name
    })
    document.addEventListener('visibilitychange', handleSidePanelVisibilityChange)
    stopGettingStartedTabOpen = subscribeGettingStartedTabOpen(() => {
      void coldStart.refreshGettingStartedTabOpen()
    })
    void (async () => {
      try {
        const applied = await voice.consumeAndApplyVoiceRecallHandoff()
        if (applied) {
          return
        }
        const payload = await consumeRecallPrefillWithRetry()
        if (!payload) {
          return
        }
        coldStart.applyRecallPrefillClue(payload.clue, { autoSubmit: payload.autoSubmit })
      } catch {
        // 忽略：无预填不阻塞 Side Panel
      }
    })()
    void coldStart.loadFirstSaveState()
    void coldStart.refreshGettingStartedTabOpen()
    void coldStart.probeMemoryVault()
    void coldStart.refreshBookmarkSyncSetting()
    void coldStart.refreshBookmarkImportSkipped()
    void composer.refreshPageContextDomain()
    coldStart.startImportPolling()
    coldStart.startColdStartPolling()
    void coldStart.hydrateColdStartPostReleaseDismissed()
  })

  onUnmounted(() => {
    sidePanelUnmountedBox.current = true
    chrome.runtime.onMessage.removeListener(recall.handleRecallVisibleProgressPush)
    chrome.runtime.onMessage.removeListener(recall.handleRecallSaneFusionUpdatePush)
    chrome.runtime.onMessage.removeListener(vaultBadge.handleExcerptCaptureSucceededPush)
    chrome.storage.onChanged.removeListener(handleSidePanelStorageChanged)
    identity.clearCaptchaRetryTimer()
    recall.clearRecallVisibleProgressUi()
    vaultBadge.clearVaultSessionSaveCount()
    coldStart.clearColdStartPostReleaseBannerExpiry()
    void recall.handlePanelCloseOutcome()
    recall.recallTelemetry.clearActiveTask()
    recall.bumpRecallRequestIdOnUnmount()
    coldStart.stopImportPolling()
    coldStart.stopColdStartPolling()
    stopWatchAuthSession?.()
    stopWatchAuthSession = null
    stopWatchPreferredName?.()
    stopWatchPreferredName = null
    document.removeEventListener('visibilitychange', handleSidePanelVisibilityChange)
    stopGettingStartedTabOpen?.()
    stopGettingStartedTabOpen = null
    composer.detachPageContextTabListeners()
    stopBrowserOnline?.()
    stopBrowserOnline = null
  })
}
