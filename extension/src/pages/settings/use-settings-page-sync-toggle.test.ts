/**
 * 同步开关乐观翻转：立即翻转；失败回滚；隐私未确认不翻转。
 */
import { effectScope, type EffectScope } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const fetchAuthStateMock = vi.hoisted(() => vi.fn())
const fetchSyncStatusMock = vi.hoisted(() => vi.fn())
const fetchSubscriptionStatusMock = vi.hoisted(() => vi.fn())
const fetchUserSettingsMock = vi.hoisted(() => vi.fn())
const fetchExtensionCommandsMock = vi.hoisted(() => vi.fn())
const fetchChromeBookmarkImportStatusMock = vi.hoisted(() => vi.fn())
const fetchBehaviorHistoryImportStatusMock = vi.hoisted(() => vi.fn())
const fetchLoginMigrationStatusMock = vi.hoisted(() => vi.fn())
const fetchAiHostedQuotaMock = vi.hoisted(() => vi.fn())
const setSyncEnabledMock = vi.hoisted(() => vi.fn())
const ackPrivacyNoticeMock = vi.hoisted(() => vi.fn())
const showToastErrorMock = vi.hoisted(() => vi.fn())
const getSyncRuntimeMock = vi.hoisted(() => vi.fn())

vi.mock('@/infrastructure/messaging/background-client', () => ({
  ackPrivacyNotice: (...args: unknown[]) => ackPrivacyNoticeMock(...args),
  authSignIn: vi.fn(),
  authSignOut: vi.fn(),
  clearLocalMemory: vi.fn(),
  clearLocalRecallAdaptation: vi.fn(),
  deleteAccount: vi.fn(),
  deleteCloudMemory: vi.fn(),
  clearBehaviorHistoryMessage: vi.fn(),
  ensureChromeBookmarksImportedMessage: vi.fn(),
  fetchBehaviorHistoryImportStatus: (...args: unknown[]) =>
    fetchBehaviorHistoryImportStatusMock(...args),
  importBehaviorHistoryMessage: vi.fn(),
  fetchAuthState: (...args: unknown[]) => fetchAuthStateMock(...args),
  fetchChromeBookmarkImportStatus: (...args: unknown[]) =>
    fetchChromeBookmarkImportStatusMock(...args),
  fetchExtensionCommands: (...args: unknown[]) => fetchExtensionCommandsMock(...args),
  fetchSubscriptionStatus: (...args: unknown[]) => fetchSubscriptionStatusMock(...args),
  fetchSyncStatus: (...args: unknown[]) => fetchSyncStatusMock(...args),
  fetchUserSettings: (...args: unknown[]) => fetchUserSettingsMock(...args),
  listMemoryItems: vi.fn(),
  listAccountDevices: vi.fn(async () => ({ ok: true, devices: [], currentDeviceId: null })),
  renameAccountDevice: vi.fn(),
  revokeAccountDevice: vi.fn(),
  createBillingPortalSession: vi.fn(),
  openChromeShortcutsPage: vi.fn(),
  fetchAiHostedQuota: (...args: unknown[]) => fetchAiHostedQuotaMock(...args),
  fetchDualThreadLearningStatus: vi.fn(async () => ({ ok: false })),
  deleteDualThreadContributedSketches: vi.fn(),
  setSyncEnabled: (...args: unknown[]) => setSyncEnabledMock(...args),
  setMcpReadOnly: vi.fn(),
  runIncrementalMemorySync: vi.fn(),
  updateUserSettings: vi.fn(),
  importLocalMemory: vi.fn(),
  fetchLoginMigrationStatus: (...args: unknown[]) => fetchLoginMigrationStatusMock(...args),
  resolveLoginMigration: vi.fn()
}))

vi.mock('@/infrastructure/i18n/t', () => ({
  t: (key: string, substitutions?: string[]) =>
    substitutions?.length ? `${key}:${substitutions.join(',')}` : key
}))

vi.mock('@/infrastructure/i18n/background-error', () => ({
  formatAccountDevicesError: (input: { errorCode: string; error?: string }) =>
    input.error ? `${input.errorCode}:${input.error}` : input.errorCode,
  tAccountSyncError: (code: string) => code,
  tChromeBookmarkImportError: (code: string) => code,
  tCommandsError: (code: string) => code,
  tImportError: (code: string) => code,
  tLocalMemoryImportError: (code: string) => code,
  tSettingsError: (code: string) => code
}))

vi.mock('@/ui/use-app-toast', () => ({
  useAppToast: () => ({
    success: vi.fn(),
    error: showToastErrorMock
  })
}))

vi.mock('@/infrastructure/auth/watch-auth-session-storage', () => ({
  watchAuthSessionStorage: () => () => {}
}))

vi.mock('@/infrastructure/browser/browser-online', () => ({
  readBrowserOnline: () => true
}))

vi.mock('@/infrastructure/browser/website-page', () => ({
  getWebsiteBaseUrl: () => 'https://yiveno.com'
}))

vi.mock('@/infrastructure/identity/sync-runtime-service', () => ({
  getSyncRuntime: (...args: unknown[]) => getSyncRuntimeMock(...args),
  patchSyncRuntime: vi.fn(),
  settleSyncRuntimeSuccess: vi.fn(),
  setSyncRuntime: vi.fn(),
  resetSyncRuntimeToDefault: vi.fn(),
  watchSyncRuntimeStorage: () => () => {}
}))

vi.mock('@/infrastructure/identity/sync-prefs-service', () => ({
  getSyncPrefs: vi.fn(async () => ({ enabled: false }))
}))

vi.mock('@/infrastructure/identity/privacy-prefs-service', () => ({
  getPrivacyPrefs: vi.fn(async () => {
    const { PRIVACY_NOTICE_VERSION } = await import('@/core/identity/privacy-prefs')
    return { noticeAckedVersion: PRIVACY_NOTICE_VERSION }
  })
}))

vi.mock('@/infrastructure/identity/device-session-service', () => ({
  getDeviceSession: vi.fn(async () => ({
    deviceToken: 'ydt_' + 'a'.repeat(64),
    deviceId: '33333333-3333-4333-8333-333333333333',
    userId: '22222222-2222-4222-8222-222222222222',
    createdAt: '2026-01-01T00:00:00.000Z',
    email: 'a@example.com',
    displayName: 'A'
  })),
  clearDeviceSession: vi.fn(),
  setDeviceSession: vi.fn()
}))

vi.mock('@/infrastructure/identity/trial-token-session-service', () => ({
  getTrialTokenSession: vi.fn(async () => null)
}))

vi.mock('@/infrastructure/identity/subscription-service', () => ({
  getSubscriptionSnapshot: vi.fn(async () => ({
    isPro: true,
    fetchedAt: new Date().toISOString(),
    tier: 'pro'
  }))
}))

vi.mock('@/infrastructure/settings/user-settings-service', () => ({
  getUserSettings: vi.fn(async () => ({
    selectionToolbarActions: [],
    voiceRecallOpenEnabled: false,
    captureEchoEnabled: false,
    voiceResultNotificationEnabled: false,
    chromeBookmarkSyncEnabled: false,
    aiFeaturesEnabled: true,
    contentExtractEnabled: true,
    linkStatusSweepEnabled: false
  }))
}))

import { useSettingsPage } from '@/pages/settings/use-settings-page'

type Harness = {
  api: ReturnType<typeof useSettingsPage>
  scope: EffectScope
}

function mountPage(): Harness {
  const scope = effectScope()
  const api = scope.run(() => useSettingsPage())!
  return { api, scope }
}

describe('handleSyncToggle 乐观翻转', () => {
  let harness: Harness | null = null

  beforeEach(() => {
    vi.clearAllMocks()
    vi.stubGlobal('chrome', {
      runtime: { id: 'ext-sync-toggle' },
      storage: { onChanged: { addListener: vi.fn(), removeListener: vi.fn() } }
    })
    getSyncRuntimeMock.mockResolvedValue({ state: 'idle' })
    fetchAuthStateMock.mockResolvedValue({
      ok: true,
      signedIn: true,
      email: 'a@example.com',
      displayName: 'A',
      syncPrefs: { enabled: false },
      binding: { accountId: '22222222-2222-4222-8222-222222222222' },
      hasInstallTrialToken: false
    })
    fetchSyncStatusMock.mockResolvedValue({
      ok: true,
      syncEnabled: false,
      localCount: 0,
      accountOwnerCount: 0,
      localProfileOwnerCount: 0,
      remoteCount: 0,
      pendingPushCount: 0,
      localSyncableCount: 0,
      localProfileSyncableCount: 0,
      bookmarkNoteCount: 0,
      localOnlyPreferenceCount: 0,
      pendingPreferenceCount: 0,
      pendingBookmarkNoteCount: 0,
      localProfilePreferenceCount: 0,
      localProfileBookmarkNoteCount: 0,
      pendingImageCount: 0,
      localProfileImageCount: 0,
      unpreservableImageCount: 0,
      imagePrivacyBlockedImageCount: 0,
      readyImageCount: 0,
      hasClearableLocalResidue: false,
      privacyNoticeAcked: true
    })
    fetchSubscriptionStatusMock.mockResolvedValue({
      ok: true,
      isPro: true,
      snapshot: { isPro: true, fetchedAt: new Date().toISOString(), tier: 'pro' }
    })
    fetchUserSettingsMock.mockResolvedValue({ ok: true, settings: {} })
    fetchExtensionCommandsMock.mockResolvedValue({ ok: true, commands: [] })
    fetchChromeBookmarkImportStatusMock.mockResolvedValue({ ok: true, state: null })
    fetchBehaviorHistoryImportStatusMock.mockResolvedValue({ ok: true, state: null })
    fetchLoginMigrationStatusMock.mockResolvedValue({ ok: true, needsMigration: false })
    fetchAiHostedQuotaMock.mockResolvedValue({ ok: true })
  })

  afterEach(() => {
    harness?.scope.stop()
    harness = null
  })

  it('失败回滚到翻转前；成功保持开', async () => {
    harness = mountPage()
    const { api } = harness
    await api.loadSyncContext()
    api.subscriptionIsPro.value = true
    api.privacyNoticeAcked.value = true
    api.syncEnabled.value = false

    let resolveEnable: (value: unknown) => void = () => undefined
    setSyncEnabledMock.mockReturnValue(
      new Promise(resolve => {
        resolveEnable = resolve
      })
    )

    const pending = api.handleSyncToggle(true)
    expect(api.syncEnabled.value).toBe(true)
    expect(api.savingSync.value).toBe(true)
    expect(api.syncIconSpinning.value).toBe(true)

    resolveEnable({ ok: false, errorCode: 'SYNC_REPLACE_LOCAL_FAILED' })
    await pending
    expect(api.syncEnabled.value).toBe(false)
    expect(showToastErrorMock).toHaveBeenCalled()
    expect(api.savingSync.value).toBe(false)

    setSyncEnabledMock.mockResolvedValue({
      ok: true,
      syncPrefs: { enabled: true },
      localCount: 0,
      remoteCount: 0
    })
    fetchSyncStatusMock.mockResolvedValue({
      ok: true,
      syncEnabled: true,
      localCount: 0,
      accountOwnerCount: 0,
      localProfileOwnerCount: 0,
      remoteCount: 0,
      pendingPushCount: 0,
      localSyncableCount: 0,
      localProfileSyncableCount: 0,
      bookmarkNoteCount: 0,
      localOnlyPreferenceCount: 0,
      pendingPreferenceCount: 0,
      pendingBookmarkNoteCount: 0,
      localProfilePreferenceCount: 0,
      localProfileBookmarkNoteCount: 0,
      pendingImageCount: 0,
      localProfileImageCount: 0,
      unpreservableImageCount: 0,
      imagePrivacyBlockedImageCount: 0,
      readyImageCount: 0,
      hasClearableLocalResidue: false,
      privacyNoticeAcked: true
    })
    await api.handleSyncToggle(true)
    expect(api.syncEnabled.value).toBe(true)
  })

  it('隐私未确认：不翻转，只开弹窗', async () => {
    harness = mountPage()
    const { api } = harness
    await api.loadSyncContext()
    api.subscriptionIsPro.value = true
    api.privacyNoticeAcked.value = false
    api.syncEnabled.value = false

    await api.handleSyncToggle(true)
    expect(api.syncEnabled.value).toBe(false)
    expect(setSyncEnabledMock).not.toHaveBeenCalled()
    expect(api.confirmDialogAction.value).toBe('privacy_sync')
  })

  it('晚到 status 响应不得覆盖 savingSync 期间的开关', async () => {
    harness = mountPage()
    const { api } = harness
    await api.loadSyncContext()
    api.subscriptionIsPro.value = true
    api.privacyNoticeAcked.value = true
    api.syncEnabled.value = false

    let resolveStatus: (value: unknown) => void = () => undefined
    fetchSyncStatusMock.mockReturnValueOnce(
      new Promise(resolve => {
        resolveStatus = resolve
      })
    )

    const refreshPending = api.refreshSyncStatus()

    let resolveEnable: (value: unknown) => void = () => undefined
    setSyncEnabledMock.mockReturnValue(
      new Promise(resolve => {
        resolveEnable = resolve
      })
    )
    const togglePending = api.handleSyncToggle(true)
    expect(api.syncEnabled.value).toBe(true)
    expect(api.savingSync.value).toBe(true)

    resolveStatus({
      ok: true,
      syncEnabled: false,
      localCount: 0,
      accountOwnerCount: 0,
      localProfileOwnerCount: 0,
      remoteCount: 0,
      pendingPushCount: 0,
      localSyncableCount: 0,
      localProfileSyncableCount: 0,
      bookmarkNoteCount: 0,
      localOnlyPreferenceCount: 0,
      pendingPreferenceCount: 0,
      pendingBookmarkNoteCount: 0,
      localProfilePreferenceCount: 0,
      localProfileBookmarkNoteCount: 0,
      pendingImageCount: 0,
      localProfileImageCount: 0,
      unpreservableImageCount: 0,
      imagePrivacyBlockedImageCount: 0,
      readyImageCount: 0,
      hasClearableLocalResidue: false,
      privacyNoticeAcked: true
    })
    await refreshPending
    expect(api.syncEnabled.value).toBe(true)

    resolveEnable({
      ok: true,
      syncPrefs: { enabled: true },
      localCount: 0,
      remoteCount: 0
    })
    fetchSyncStatusMock.mockResolvedValue({
      ok: true,
      syncEnabled: true,
      localCount: 0,
      accountOwnerCount: 0,
      localProfileOwnerCount: 0,
      remoteCount: 0,
      pendingPushCount: 0,
      localSyncableCount: 0,
      localProfileSyncableCount: 0,
      bookmarkNoteCount: 0,
      localOnlyPreferenceCount: 0,
      pendingPreferenceCount: 0,
      pendingBookmarkNoteCount: 0,
      localProfilePreferenceCount: 0,
      localProfileBookmarkNoteCount: 0,
      pendingImageCount: 0,
      localProfileImageCount: 0,
      unpreservableImageCount: 0,
      imagePrivacyBlockedImageCount: 0,
      readyImageCount: 0,
      hasClearableLocalResidue: false,
      privacyNoticeAcked: true
    })
    await togglePending
    expect(api.syncEnabled.value).toBe(true)
  })

  it('stale running 到点后 icon 停转（页内自愈）', async () => {
    vi.useFakeTimers()
    try {
      harness = mountPage()
      const { api } = harness
      await api.loadSyncContext()

      const startedAt = new Date(Date.now() - 5 * 60 * 1000 + 1000).toISOString()
      api.syncRuntime.value = { state: 'running', startedAt }
      api.syncRuntimeKnown.value = true
      expect(api.syncIconSpinning.value).toBe(true)

      await vi.advanceTimersByTimeAsync(1500)
      expect(api.syncIconSpinning.value).toBe(false)
    } finally {
      vi.useRealTimers()
    }
  })

  it('privacy_sync 确认后弹窗立即关闭，不在弹窗内 loading', async () => {
    harness = mountPage()
    const { api } = harness
    await api.loadSyncContext()
    api.subscriptionIsPro.value = true
    api.privacyNoticeAcked.value = false
    api.syncEnabled.value = false

    await api.handleSyncToggle(true)
    expect(api.confirmDialogAction.value).toBe('privacy_sync')
    api.privacySyncConsentChecked.value = true

    let resolveAck: (value: unknown) => void = () => undefined
    ackPrivacyNoticeMock.mockReturnValue(
      new Promise(resolve => {
        resolveAck = resolve
      })
    )
    setSyncEnabledMock.mockResolvedValue({
      ok: true,
      syncPrefs: { enabled: true },
      localCount: 0,
      remoteCount: 0
    })

    const running = api.runConfirmDialog()
    // 确认瞬间：弹窗已关、无处理中文案驱动、ack 仍在飞
    expect(api.confirmDialogAction.value).toBe(null)
    expect(api.confirmDialogOpen.value).toBe(false)
    expect(api.confirmDialogLoading.value).toBe(false)
    expect(ackPrivacyNoticeMock).toHaveBeenCalled()
    expect(api.savingSync.value).toBe(true)

    resolveAck({ ok: true })
    await running
    expect(api.savingSync.value).toBe(false)
    expect(api.syncEnabled.value).toBe(true)
    expect(api.privacyNoticeAcked.value).toBe(true)
  })

  it('同步进行期开关不可翻转；落定后恢复可点', async () => {
    harness = mountPage()
    const { api } = harness
    await api.loadSyncContext()
    api.subscriptionIsPro.value = true
    api.privacyNoticeAcked.value = true
    api.syncEnabled.value = false

    let resolveEnable: (value: unknown) => void = () => undefined
    setSyncEnabledMock.mockReturnValue(
      new Promise(resolve => {
        resolveEnable = resolve
      })
    )

    const pending = api.handleSyncToggle(true)
    expect(api.syncEnabled.value).toBe(true)
    expect(api.savingSync.value).toBe(true)
    expect(api.syncToggleDisabled.value).toBe(true)

    // 进行期再点关闭：无效果、不排队
    await api.handleSyncToggle(false)
    expect(api.syncEnabled.value).toBe(true)
    expect(setSyncEnabledMock).toHaveBeenCalledTimes(1)

    resolveEnable({
      ok: true,
      syncPrefs: { enabled: true },
      localCount: 0,
      remoteCount: 0
    })
    fetchSyncStatusMock.mockResolvedValue({
      ok: true,
      syncEnabled: true,
      localCount: 0,
      accountOwnerCount: 0,
      localProfileOwnerCount: 0,
      remoteCount: 0,
      pendingPushCount: 0,
      localSyncableCount: 0,
      localProfileSyncableCount: 0,
      bookmarkNoteCount: 0,
      localOnlyPreferenceCount: 0,
      pendingPreferenceCount: 0,
      pendingBookmarkNoteCount: 0,
      localProfilePreferenceCount: 0,
      localProfileBookmarkNoteCount: 0,
      pendingImageCount: 0,
      localProfileImageCount: 0,
      unpreservableImageCount: 0,
      imagePrivacyBlockedImageCount: 0,
      readyImageCount: 0,
      hasClearableLocalResidue: false,
      privacyNoticeAcked: true
    })
    await pending
    expect(api.savingSync.value).toBe(false)
    expect(api.syncToggleDisabled.value).toBe(false)

    // 落定后可再关
    setSyncEnabledMock.mockResolvedValue({
      ok: true,
      syncPrefs: { enabled: false },
      localCount: 0,
      remoteCount: 0
    })
    await api.handleSyncToggle(false)
    expect(api.syncEnabled.value).toBe(false)
    expect(setSyncEnabledMock).toHaveBeenCalledTimes(2)
  })

  it('关同步进行期同样禁用；点击开启不翻转', async () => {
    harness = mountPage()
    const { api } = harness
    await api.loadSyncContext()
    api.subscriptionIsPro.value = true
    api.privacyNoticeAcked.value = true
    api.syncEnabled.value = true

    let resolveDisable: (value: unknown) => void = () => undefined
    setSyncEnabledMock.mockReturnValue(
      new Promise(resolve => {
        resolveDisable = resolve
      })
    )

    const pending = api.handleSyncToggle(false)
    expect(api.syncEnabled.value).toBe(false)
    expect(api.savingSync.value).toBe(true)
    expect(api.syncToggleDisabled.value).toBe(true)

    await api.handleSyncToggle(true)
    expect(api.syncEnabled.value).toBe(false)
    expect(setSyncEnabledMock).toHaveBeenCalledTimes(1)

    resolveDisable({
      ok: true,
      syncPrefs: { enabled: false },
      localCount: 0,
      remoteCount: 0
    })
    await pending
    expect(api.savingSync.value).toBe(false)
    expect(api.syncToggleDisabled.value).toBe(false)
  })

  it('取消 privacy_sync 弹窗零副作用', async () => {
    harness = mountPage()
    const { api } = harness
    await api.loadSyncContext()
    api.subscriptionIsPro.value = true
    api.privacyNoticeAcked.value = false
    api.syncEnabled.value = false

    await api.handleSyncToggle(true)
    expect(api.confirmDialogAction.value).toBe('privacy_sync')
    api.privacySyncConsentChecked.value = true

    api.closeConfirmDialog()
    expect(api.confirmDialogAction.value).toBe(null)
    expect(api.pendingSyncEnable.value).toBe(null)
    expect(api.privacySyncConsentChecked.value).toBe(false)
    expect(api.syncEnabled.value).toBe(false)
    expect(api.privacyNoticeAcked.value).toBe(false)
    expect(ackPrivacyNoticeMock).not.toHaveBeenCalled()
    expect(setSyncEnabledMock).not.toHaveBeenCalled()
    expect(api.savingSync.value).toBe(false)
  })

  it('counted 进度回流不引发递归更新；idle 后开关可点', async () => {
    harness = mountPage()
    const { api } = harness
    await api.loadSyncContext()
    api.subscriptionIsPro.value = true
    api.privacyNoticeAcked.value = true
    api.syncEnabled.value = false

    // 旧实现：watch(presentation) 写 latch ref → computed 再读 → Maximum recursive updates
    expect(() => {
      for (let i = 0; i < 30; i++) {
        api.syncRuntime.value = {
          state: 'running',
          startedAt: new Date().toISOString(),
          progressPhase: 'align_merge',
          progressProcessed: Math.min(12 + i, 78),
          progressTotal: 78,
          progressCountKind: 'raw'
        }
        api.syncRuntimeKnown.value = true
        void api.syncProgressPresentation.value
        void api.syncStatusView.value
        void api.syncIconSpinning.value
      }
    }).not.toThrow()

    expect(api.syncProgressPresentation.value.mode).toBe('counted')

    api.syncRuntime.value = {
      state: 'idle',
      lastCompletedAt: new Date().toISOString()
    }
    void api.syncProgressPresentation.value
    expect(api.syncToggleDisabled.value).toBe(false)

    setSyncEnabledMock.mockResolvedValue({
      ok: true,
      syncPrefs: { enabled: true },
      localCount: 0,
      remoteCount: 0
    })
    fetchSyncStatusMock.mockResolvedValue({
      ok: true,
      syncEnabled: true,
      localCount: 0,
      accountOwnerCount: 0,
      localProfileOwnerCount: 0,
      remoteCount: 0,
      pendingPushCount: 0,
      localSyncableCount: 0,
      localProfileSyncableCount: 0,
      bookmarkNoteCount: 0,
      localOnlyPreferenceCount: 0,
      pendingPreferenceCount: 0,
      pendingBookmarkNoteCount: 0,
      localProfilePreferenceCount: 0,
      localProfileBookmarkNoteCount: 0,
      pendingImageCount: 0,
      localProfileImageCount: 0,
      unpreservableImageCount: 0,
      imagePrivacyBlockedImageCount: 0,
      readyImageCount: 0,
      hasClearableLocalResidue: false,
      privacyNoticeAcked: true
    })
    await api.handleSyncToggle(true)
    expect(api.syncEnabled.value).toBe(true)
  })
})
