/**
 * 设置页 USER_SETTINGS_STORAGE_KEY 订阅：外部写入同步开关；saving 中不覆盖。
 */
import { effectScope, nextTick, type EffectScope } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { DEFAULT_USER_SETTINGS, USER_SETTINGS_STORAGE_KEY } from '@/core/settings/user-settings'

const fetchAuthStateMock = vi.hoisted(() => vi.fn())
const fetchSyncStatusMock = vi.hoisted(() => vi.fn())
const fetchSubscriptionStatusMock = vi.hoisted(() => vi.fn())
const fetchUserSettingsMock = vi.hoisted(() => vi.fn())
const fetchExtensionCommandsMock = vi.hoisted(() => vi.fn())
const fetchChromeBookmarkImportStatusMock = vi.hoisted(() => vi.fn())
const fetchBehaviorHistoryImportStatusMock = vi.hoisted(() => vi.fn())
const fetchLoginMigrationStatusMock = vi.hoisted(() => vi.fn())
const fetchAiHostedQuotaMock = vi.hoisted(() => vi.fn())
const updateUserSettingsMock = vi.hoisted(() => vi.fn())

vi.mock('@/infrastructure/messaging/background-client', () => ({
  ackPrivacyNotice: vi.fn(),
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
  setSyncEnabled: vi.fn(),
  setMcpReadOnly: vi.fn(),
  runIncrementalMemorySync: vi.fn(),
  updateUserSettings: (...args: unknown[]) => updateUserSettingsMock(...args),
  importLocalMemory: vi.fn(),
  fetchLoginMigrationStatus: (...args: unknown[]) => fetchLoginMigrationStatusMock(...args),
  resolveLoginMigration: vi.fn(),
  fetchPreferredName: vi.fn(async () => ({ ok: true, preferredName: null })),
  updatePreferredName: vi.fn(),
  getMemoryMediaUsage: vi.fn(),
  clearPagePreviewCache: vi.fn()
}))

vi.mock('@/infrastructure/i18n/t', () => ({
  t: (key: string) => key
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
    error: vi.fn()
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

describe('Settings · USER_SETTINGS_STORAGE_KEY 订阅', () => {
  let harness: Harness | null = null

  beforeEach(() => {
    fetchAuthStateMock.mockReset()
    fetchSyncStatusMock.mockReset()
    fetchSubscriptionStatusMock.mockReset()
    fetchUserSettingsMock.mockReset()
    fetchExtensionCommandsMock.mockReset()
    fetchChromeBookmarkImportStatusMock.mockReset()
    fetchBehaviorHistoryImportStatusMock.mockReset()
    fetchLoginMigrationStatusMock.mockReset()
    fetchAiHostedQuotaMock.mockReset()
    updateUserSettingsMock.mockReset()

    vi.stubGlobal('chrome', {
      runtime: { id: 'ext-user-settings-storage' },
      storage: { onChanged: { addListener: vi.fn(), removeListener: vi.fn() } },
      permissions: { request: vi.fn() }
    })

    fetchAuthStateMock.mockResolvedValue({
      ok: true,
      signedIn: false,
      user: null
    })
    fetchSyncStatusMock.mockResolvedValue({ ok: true, enabled: false })
    fetchSubscriptionStatusMock.mockResolvedValue({ ok: true, isPro: false })
    fetchUserSettingsMock.mockResolvedValue({
      ok: true,
      settings: { ...DEFAULT_USER_SETTINGS, chromeBookmarkSyncEnabled: false }
    })
    fetchExtensionCommandsMock.mockResolvedValue({ ok: true, commands: [] })
    fetchChromeBookmarkImportStatusMock.mockResolvedValue({ ok: true, state: null })
    fetchBehaviorHistoryImportStatusMock.mockResolvedValue({
      ok: true,
      enabled: false,
      intent: false,
      permissionGranted: false,
      statsCount: 0,
      state: null
    })
    fetchLoginMigrationStatusMock.mockResolvedValue({ ok: true, needed: false })
    fetchAiHostedQuotaMock.mockResolvedValue({
      ok: false,
      errorCode: 'AI_HOSTED_QUOTA_AUTH_REQUIRED'
    })
  })

  afterEach(() => {
    harness?.scope.stop()
    harness = null
    vi.unstubAllGlobals()
  })

  async function readyPage(): Promise<ReturnType<typeof useSettingsPage>> {
    harness = mountPage()
    await harness.api.loadUserSettings()
    await nextTick()
    expect(harness.api.settingsState.value).toBe('ready')
    expect(harness.api.chromeBookmarkSyncEnabled.value).toBe(false)
    return harness.api
  }

  it('外部写入 false→true：设置页书签同步开关随变', async () => {
    const api = await readyPage()
    fetchChromeBookmarkImportStatusMock.mockClear()

    api.onSettingsStorageChanged(
      {
        [USER_SETTINGS_STORAGE_KEY]: {
          newValue: { ...DEFAULT_USER_SETTINGS, chromeBookmarkSyncEnabled: true }
        }
      },
      'local'
    )
    await nextTick()

    expect(api.chromeBookmarkSyncEnabled.value).toBe(true)
    expect(fetchChromeBookmarkImportStatusMock).toHaveBeenCalled()
  })

  it('外部写入 selectionAutoTitleEnabled：设置页开关随变', async () => {
    const api = await readyPage()
    expect(api.selectionAutoTitleEnabled.value).toBe(true)

    api.onSettingsStorageChanged(
      {
        [USER_SETTINGS_STORAGE_KEY]: {
          newValue: { ...DEFAULT_USER_SETTINGS, selectionAutoTitleEnabled: false }
        }
      },
      'local'
    )
    await nextTick()

    expect(api.selectionAutoTitleEnabled.value).toBe(false)
  })

  it('saving 中外部写入不覆盖本页开关', async () => {
    const api = await readyPage()
    api.savingChromeBookmarkSync.value = true

    api.onSettingsStorageChanged(
      {
        [USER_SETTINGS_STORAGE_KEY]: {
          newValue: { ...DEFAULT_USER_SETTINGS, chromeBookmarkSyncEnabled: true }
        }
      },
      'local'
    )
    await nextTick()

    expect(api.chromeBookmarkSyncEnabled.value).toBe(false)
  })
})
