/**
 * 通用确认弹窗：新 danger action 的 title / tone / loading 分支。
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
const clearBehaviorHistoryMessageMock = vi.hoisted(() => vi.fn())
const deleteDualThreadContributedSketchesMock = vi.hoisted(() => vi.fn())

vi.mock('@/infrastructure/messaging/background-client', () => ({
  ackPrivacyNotice: vi.fn(),
  authSignIn: vi.fn(),
  authSignOut: vi.fn(),
  clearLocalMemory: vi.fn(),
  clearLocalRecallAdaptation: vi.fn(),
  clearOrphanOwners: vi.fn(),
  deleteAccount: vi.fn(),
  deleteCloudMemory: vi.fn(),
  clearBehaviorHistoryMessage: (...args: unknown[]) => clearBehaviorHistoryMessageMock(...args),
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
  deleteDualThreadContributedSketches: (...args: unknown[]) =>
    deleteDualThreadContributedSketchesMock(...args),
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

describe('SettingsConfirmAction 新 danger 分支', () => {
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
    clearBehaviorHistoryMessageMock.mockReset()
    deleteDualThreadContributedSketchesMock.mockReset()

    fetchSyncStatusMock.mockResolvedValue({
      ok: true,
      syncEnabled: false,
      localCount: 0,
      accountOwnerCount: 0,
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

  it('delete_dual_thread_contributed：title/tone/loading', async () => {
    harness = mountPage()
    harness.api.handleDeleteDualThreadContributedSketches()

    expect(harness.api.confirmDialogAction.value).toBe('delete_dual_thread_contributed')
    expect(harness.api.confirmDialogTitle.value).toBe('settings_dual_thread_delete_contributed')
    expect(harness.api.confirmDialogBody.value).toBe(
      'settings_dual_thread_delete_contributed_confirm'
    )
    expect(harness.api.confirmDialogTone.value).toBe('danger')
    expect(harness.api.confirmDialogLoading.value).toBe(false)

    let resolveDelete!: (value: unknown) => void
    deleteDualThreadContributedSketchesMock.mockReturnValue(
      new Promise(resolve => {
        resolveDelete = resolve
      })
    )

    const running = harness.api.runConfirmDialog()
    expect(harness.api.confirmDialogLoading.value).toBe(true)
    expect(harness.api.dualThreadDeleteWorking.value).toBe(true)

    resolveDelete({ ok: true })
    await running

    expect(harness.api.confirmDialogAction.value).toBe(null)
    expect(harness.api.dualThreadDeleteWorking.value).toBe(false)
  })

  it('clear_behavior：title/tone/loading', async () => {
    harness = mountPage()
    harness.api.handleClearBehaviorHistory()

    expect(harness.api.confirmDialogAction.value).toBe('clear_behavior')
    expect(harness.api.confirmDialogTitle.value).toBe('settings_behavior_clear_title')
    expect(harness.api.confirmDialogBody.value).toBe('settings_behavior_clear_confirm')
    expect(harness.api.confirmDialogTone.value).toBe('danger')
    expect(harness.api.confirmDialogLoading.value).toBe(false)

    let resolveClear!: (value: unknown) => void
    clearBehaviorHistoryMessageMock.mockReturnValue(
      new Promise(resolve => {
        resolveClear = resolve
      })
    )

    const running = harness.api.runConfirmDialog()
    expect(harness.api.confirmDialogLoading.value).toBe(true)
    expect(harness.api.behaviorClearBusy.value).toBe(true)

    resolveClear({ ok: true })
    await running

    expect(harness.api.confirmDialogAction.value).toBe(null)
    expect(harness.api.behaviorClearBusy.value).toBe(false)
    expect(harness.api.behaviorClearDone.value).toBe(true)
  })
})
