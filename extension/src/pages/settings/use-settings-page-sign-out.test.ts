/**
 * openSignOutDialog：opening 期间二次调用不重复 loadSyncContext（fetchAuthState）。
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
const fetchThirdPartyCorpusSummaryMock = vi.hoisted(() => vi.fn())
const fetchLoginMigrationStatusMock = vi.hoisted(() => vi.fn())
const fetchAiHostedQuotaMock = vi.hoisted(() => vi.fn())
const authSignOutMock = vi.hoisted(() => vi.fn())

vi.mock('@/infrastructure/messaging/background-client', () => ({
  ackPrivacyNotice: vi.fn(),
  authSignIn: vi.fn(),
  authSignOut: (...args: unknown[]) => authSignOutMock(...args),
  clearLocalMemory: vi.fn(),
  clearLocalRecallAdaptation: vi.fn(),
  clearOrphanOwners: vi.fn(),
  deleteAccount: vi.fn(),
  deleteCloudMemory: vi.fn(),
  clearBehaviorHistoryMessage: vi.fn(),
  ensureChromeBookmarksImportedMessage: vi.fn(),
  exportLocalMemory: vi.fn(),
  fetchBehaviorHistoryImportStatus: (...args: unknown[]) =>
    fetchBehaviorHistoryImportStatusMock(...args),
  importBehaviorHistoryMessage: vi.fn(),
  exportOrphanOwners: vi.fn(),
  fetchAuthState: (...args: unknown[]) => fetchAuthStateMock(...args),
  fetchChromeBookmarkImportStatus: (...args: unknown[]) =>
    fetchChromeBookmarkImportStatusMock(...args),
  fetchExtensionCommands: (...args: unknown[]) => fetchExtensionCommandsMock(...args),
  fetchSubscriptionStatus: (...args: unknown[]) => fetchSubscriptionStatusMock(...args),
  fetchSyncStatus: (...args: unknown[]) => fetchSyncStatusMock(...args),
  fetchUserSettings: (...args: unknown[]) => fetchUserSettingsMock(...args),
  listMemoryItems: vi.fn(),
  openChromeShortcutsPage: vi.fn(),
  fetchAiHostedQuota: (...args: unknown[]) => fetchAiHostedQuotaMock(...args),
  fetchDualThreadLearningStatus: vi.fn(async () => ({ ok: false })),
  deleteDualThreadContributedSketches: vi.fn(),
  setSyncEnabled: vi.fn(),
  setMcpReadOnly: vi.fn(),
  runIncrementalMemorySync: vi.fn(),
  updateUserSettings: vi.fn(),
  importLocalMemory: vi.fn(),
  importThirdPartyCorpus: vi.fn(),
  fetchThirdPartyCorpusSummary: (...args: unknown[]) => fetchThirdPartyCorpusSummaryMock(...args),
  deleteThirdPartyCorpusBySource: vi.fn(),
  fetchLoginMigrationStatus: (...args: unknown[]) => fetchLoginMigrationStatusMock(...args),
  resolveLoginMigration: vi.fn()
}))

vi.mock('@/infrastructure/i18n/t', () => ({
  t: (key: string) => key
}))

vi.mock('@/infrastructure/i18n/background-error', () => ({
  tAccountSyncError: (code: string) => code,
  tChromeBookmarkImportError: (code: string) => code,
  tCommandsError: (code: string) => code,
  tImportError: (code: string) => code,
  tLocalMemoryImportError: (code: string) => code,
  tSettingsError: (code: string) => code,
  tThirdPartyImportError: (code: string) => code
}))

vi.mock('@/infrastructure/ui/use-app-toast', () => ({
  useAppToast: () => ({
    success: vi.fn(),
    error: vi.fn()
  })
}))

vi.mock('@/infrastructure/auth/watch-auth-session-storage', () => ({
  watchAuthSessionStorage: () => () => {}
}))

vi.mock('@/infrastructure/auth/watch-website-auth-ui-storage', () => ({
  watchWebsiteAuthUiStorage: () => () => {}
}))

vi.mock('@/infrastructure/auth/website-auth-ui-storage', () => ({
  readWebsiteAuthUiState: vi.fn(async () => null)
}))

vi.mock('@/infrastructure/browser/browser-online', () => ({
  readBrowserOnline: () => true
}))

vi.mock('@/infrastructure/browser/website-page', () => ({
  getWebsiteBaseUrl: () => 'https://yiveno.com'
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

function okAuthState(overrides?: Record<string, unknown>) {
  return {
    ok: true,
    signedIn: true,
    isAnonymous: false,
    email: 'a@example.com',
    displayName: 'A',
    binding: { accountId: 'acc-1' },
    syncPrefs: { enabled: false },
    ...overrides
  }
}

describe('openSignOutDialog 重入守卫', () => {
  let harness: Harness | null = null

  beforeEach(() => {
    fetchAuthStateMock.mockReset()
    fetchSyncStatusMock.mockReset()
    fetchSubscriptionStatusMock.mockReset()
    fetchUserSettingsMock.mockReset()
    fetchExtensionCommandsMock.mockReset()
    fetchChromeBookmarkImportStatusMock.mockReset()
    fetchBehaviorHistoryImportStatusMock.mockReset()
    fetchThirdPartyCorpusSummaryMock.mockReset()
    fetchLoginMigrationStatusMock.mockReset()
    fetchAiHostedQuotaMock.mockReset()
    authSignOutMock.mockReset()

    fetchSyncStatusMock.mockResolvedValue({
      ok: true,
      syncEnabled: false,
      localCount: 2,
      accountOwnerCount: 2,
      localProfileOwnerCount: 0,
      remoteCount: 0,
      orphanBucketCount: 0,
      orphanActiveCount: 0,
      lastPulledAt: null,
      privacyNoticeAcked: true
    })
    fetchSubscriptionStatusMock.mockResolvedValue({
      ok: true,
      snapshot: { isPro: false }
    })
    fetchLoginMigrationStatusMock.mockResolvedValue({
      ok: true,
      pending: false,
      excerptCount: 0,
      localBookmarkCount: 0
    })
    fetchAiHostedQuotaMock.mockResolvedValue({ ok: false })
  })

  afterEach(() => {
    harness?.scope.stop()
    harness = null
  })

  it('opening 期间二次调用不重复 fetchAuthState', async () => {
    let resolveAuth!: (value: unknown) => void
    fetchAuthStateMock.mockReturnValue(
      new Promise(resolve => {
        resolveAuth = resolve
      })
    )

    harness = mountPage()
    harness.api.signedIn.value = true

    const first = harness.api.openSignOutDialog()
    expect(harness.api.openingSignOut.value).toBe(true)
    expect(fetchAuthStateMock).toHaveBeenCalledTimes(1)

    const second = harness.api.openSignOutDialog()
    expect(fetchAuthStateMock).toHaveBeenCalledTimes(1)

    resolveAuth(okAuthState())
    await Promise.all([first, second])

    expect(harness.api.openingSignOut.value).toBe(false)
    expect(fetchAuthStateMock).toHaveBeenCalledTimes(1)
    expect(harness.api.signOutDialogOpen.value).toBe(true)
  })
})

describe('clear_local 二次确认', () => {
  let harness: Harness | null = null

  beforeEach(() => {
    fetchAuthStateMock.mockReset()
    fetchSyncStatusMock.mockReset()
    fetchSubscriptionStatusMock.mockReset()
    fetchUserSettingsMock.mockReset()
    fetchExtensionCommandsMock.mockReset()
    fetchChromeBookmarkImportStatusMock.mockReset()
    fetchBehaviorHistoryImportStatusMock.mockReset()
    fetchThirdPartyCorpusSummaryMock.mockReset()
    fetchLoginMigrationStatusMock.mockReset()
    fetchAiHostedQuotaMock.mockReset()
    authSignOutMock.mockReset()

    fetchSyncStatusMock.mockResolvedValue({
      ok: true,
      syncEnabled: false,
      localCount: 2,
      accountOwnerCount: 2,
      localProfileOwnerCount: 0,
      remoteCount: 0,
      orphanBucketCount: 0,
      orphanActiveCount: 0,
      lastPulledAt: null,
      privacyNoticeAcked: true
    })
    fetchSubscriptionStatusMock.mockResolvedValue({
      ok: true,
      snapshot: { isPro: false }
    })
    fetchLoginMigrationStatusMock.mockResolvedValue({
      ok: true,
      pending: false,
      excerptCount: 0,
      localBookmarkCount: 0
    })
    fetchAiHostedQuotaMock.mockResolvedValue({ ok: false })
    authSignOutMock.mockResolvedValue({ ok: true })
  })

  afterEach(() => {
    harness?.scope.stop()
    harness = null
  })

  it('requestSignOutClearConfirm 不调用 authSignOut，并打开二次确认', () => {
    harness = mountPage()
    harness.api.signedIn.value = true
    harness.api.syncAccountOwnerCount.value = 2
    harness.api.signOutDialogOpen.value = true

    harness.api.requestSignOutClearConfirm()

    expect(authSignOutMock).not.toHaveBeenCalled()
    expect(harness.api.signOutDialogOpen.value).toBe(false)
    expect(harness.api.signOutClearConfirmOpen.value).toBe(true)
  })

  it('确认后才调用 authSignOut(clear_local)', async () => {
    harness = mountPage()
    harness.api.signedIn.value = true
    harness.api.syncAccountOwnerCount.value = 2
    harness.api.signOutClearConfirmOpen.value = true

    await harness.api.confirmSignOut('clear_local')

    expect(authSignOutMock).toHaveBeenCalledTimes(1)
    expect(authSignOutMock).toHaveBeenCalledWith('clear_local', {
      deleteLocalExcerpts: false
    })
    expect(harness.api.signOutClearConfirmOpen.value).toBe(false)
  })

  it('取消二次确认重开退出弹窗且不调用 authSignOut', () => {
    harness = mountPage()
    harness.api.signedIn.value = true
    harness.api.syncAccountOwnerCount.value = 2
    harness.api.signOutDeleteLocalExcerpts.value = true
    harness.api.signOutClearConfirmOpen.value = true

    harness.api.closeSignOutClearConfirm()

    expect(authSignOutMock).not.toHaveBeenCalled()
    expect(harness.api.signOutClearConfirmOpen.value).toBe(false)
    expect(harness.api.signOutDialogOpen.value).toBe(true)
    expect(harness.api.signOutDeleteLocalExcerpts.value).toBe(true)
  })
})
