/**
 * 划选动作设置写路径：可见性 / 换序 / 全取消 / 缺字段容错。
 */
import { effectScope, nextTick, type EffectScope } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { DEFAULT_USER_SETTINGS } from '@/core/settings/user-settings-model'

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
  updatePreferredName: vi.fn()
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

describe('Settings · 划选动作标签写路径', () => {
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

    fetchAuthStateMock.mockResolvedValue({
      ok: true,
      signedIn: false,
      user: null
    })
    fetchSyncStatusMock.mockResolvedValue({ ok: true, enabled: false })
    fetchSubscriptionStatusMock.mockResolvedValue({ ok: true, isPro: false })
    fetchUserSettingsMock.mockResolvedValue({
      ok: true,
      settings: { ...DEFAULT_USER_SETTINGS }
    })
    fetchExtensionCommandsMock.mockResolvedValue({ ok: true, commands: [] })
    fetchChromeBookmarkImportStatusMock.mockResolvedValue({ ok: true, state: null })
    fetchBehaviorHistoryImportStatusMock.mockResolvedValue({ ok: true, state: null })
    fetchLoginMigrationStatusMock.mockResolvedValue({ ok: true, needed: false })
    fetchAiHostedQuotaMock.mockResolvedValue({
      ok: false,
      errorCode: 'AI_HOSTED_QUOTA_AUTH_REQUIRED'
    })
  })

  afterEach(() => {
    harness?.scope.stop()
    harness = null
  })

  async function readyPage(): Promise<ReturnType<typeof useSettingsPage>> {
    harness = mountPage()
    await harness.api.loadUserSettings()
    await nextTick()
    expect(harness.api.settingsState.value).toBe('ready')
    return harness.api
  }

  it('可见性：关 note → 仍保留 find；写盘', async () => {
    const api = await readyPage()
    const nextActions = [
      { id: 'save' as const, visible: true },
      { id: 'find' as const, visible: true },
      { id: 'note' as const, visible: false }
    ]
    updateUserSettingsMock.mockResolvedValue({
      ok: true,
      settings: { ...DEFAULT_USER_SETTINGS, selectionToolbarActions: nextActions }
    })

    await api.handleSelectionToolbarActionVisibility('note', false)

    expect(updateUserSettingsMock).toHaveBeenCalledWith({
      selectionToolbarActions: nextActions
    })
    expect(api.selectionToolbarActions.value).toEqual(nextActions)
    expect(api.selectionToolbarAllHidden.value).toBe(false)
    expect(api.settingsError.value).toBe('')
  })

  it('换序：reorder note→save→find', async () => {
    const api = await readyPage()
    const nextActions = [
      { id: 'note' as const, visible: true },
      { id: 'save' as const, visible: true },
      { id: 'find' as const, visible: true }
    ]
    updateUserSettingsMock.mockResolvedValue({
      ok: true,
      settings: { ...DEFAULT_USER_SETTINGS, selectionToolbarActions: nextActions }
    })

    await api.handleSelectionToolbarActionsReorder(['note', 'save', 'find'])

    expect(updateUserSettingsMock).toHaveBeenCalledWith({
      selectionToolbarActions: nextActions
    })
    expect(api.selectionToolbarActions.value).toEqual(nextActions)
  })

  it('全取消：允许写盘；allHidden=true', async () => {
    const api = await readyPage()
    const nextActions = [
      { id: 'save' as const, visible: false },
      { id: 'find' as const, visible: false },
      { id: 'note' as const, visible: false }
    ]
    updateUserSettingsMock.mockResolvedValue({
      ok: true,
      settings: {
        ...DEFAULT_USER_SETTINGS,
        selectionToolbarEnabled: false,
        selectionToolbarActions: nextActions
      }
    })

    await api.handleSelectionToolbarActionVisibility('save', false)
    await api.handleSelectionToolbarActionVisibility('find', false)
    await api.handleSelectionToolbarActionVisibility('note', false)

    expect(updateUserSettingsMock).toHaveBeenCalled()
    expect(api.selectionToolbarActions.value).toEqual(nextActions)
    expect(api.selectionToolbarAllHidden.value).toBe(true)
    expect(api.selectionToolbarEnabled.value).toBe(false)
  })

  it('只剩 find：可写盘', async () => {
    const api = await readyPage()
    const nextActions = [
      { id: 'save' as const, visible: false },
      { id: 'find' as const, visible: true },
      { id: 'note' as const, visible: false }
    ]
    updateUserSettingsMock.mockResolvedValue({
      ok: true,
      settings: { ...DEFAULT_USER_SETTINGS, selectionToolbarActions: nextActions }
    })

    await api.handleSelectionToolbarActionVisibility('save', false)
    updateUserSettingsMock.mockResolvedValue({
      ok: true,
      settings: { ...DEFAULT_USER_SETTINGS, selectionToolbarActions: nextActions }
    })
    await api.handleSelectionToolbarActionVisibility('note', false)

    expect(api.selectionToolbarActions.value).toEqual(nextActions)
    expect(api.selectionToolbarAllHidden.value).toBe(false)
  })

  it('加载中禁用：写路径早退', async () => {
    const api = await readyPage()
    api.settingsState.value = 'loading'
    await nextTick()
    expect(api.selectionToolbarActionsDisabled.value).toBe(true)

    updateUserSettingsMock.mockClear()
    await api.handleSelectionToolbarActionVisibility('note', false)
    await api.handleSelectionToolbarActionsReorder(['note', 'save', 'find'])
    expect(updateUserSettingsMock).not.toHaveBeenCalled()
  })
})

describe('Settings · 设置加载（划选动作字段容错）', () => {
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

    fetchAuthStateMock.mockResolvedValue({
      ok: true,
      signedIn: false,
      user: null
    })
    fetchSyncStatusMock.mockResolvedValue({ ok: true, enabled: false })
    fetchSubscriptionStatusMock.mockResolvedValue({ ok: true, isPro: false })
    fetchExtensionCommandsMock.mockResolvedValue({ ok: true, commands: [] })
    fetchChromeBookmarkImportStatusMock.mockResolvedValue({ ok: true, state: null })
    fetchBehaviorHistoryImportStatusMock.mockResolvedValue({ ok: true, state: null })
    fetchLoginMigrationStatusMock.mockResolvedValue({ ok: true, needed: false })
    fetchAiHostedQuotaMock.mockResolvedValue({
      ok: false,
      errorCode: 'AI_HOSTED_QUOTA_AUTH_REQUIRED'
    })
  })

  afterEach(() => {
    harness?.scope.stop()
    harness = null
  })

  it('成功路径：完整 settings → ready，动作表就位（含 find）', async () => {
    fetchUserSettingsMock.mockResolvedValue({
      ok: true,
      settings: {
        ...DEFAULT_USER_SETTINGS,
        selectionToolbarActions: [
          { id: 'note', visible: true },
          { id: 'find', visible: true },
          { id: 'save', visible: false }
        ]
      }
    })
    harness = mountPage()
    await harness.api.loadUserSettings()
    await nextTick()

    expect(harness.api.settingsState.value).toBe('ready')
    expect(harness.api.settingsError.value).toBe('')
    expect(harness.api.selectionToolbarActions.value).toEqual([
      { id: 'note', visible: true },
      { id: 'find', visible: true },
      { id: 'save', visible: false }
    ])
    expect(harness.api.selectionToolbarActionsDisabled.value).toBe(false)
  })

  it('旧 SW / 缺 selectionToolbarActions：字段回落默认，整页不得 error', async () => {
    const legacySettings = { ...DEFAULT_USER_SETTINGS } as Record<string, unknown>
    delete legacySettings.selectionToolbarActions
    fetchUserSettingsMock.mockResolvedValue({
      ok: true,
      settings: legacySettings
    })
    harness = mountPage()
    await harness.api.loadUserSettings()
    await nextTick()

    expect(harness.api.settingsState.value).toBe('ready')
    expect(harness.api.settingsError.value).toBe('')
    expect(harness.api.selectionToolbarActions.value).toEqual(
      DEFAULT_USER_SETTINGS.selectionToolbarActions
    )
    expect(harness.api.selectionToolbarEnabled.value).toBe(true)
  })

  it('旧两动作表缺 find：加载后插第二位，不炸页', async () => {
    fetchUserSettingsMock.mockResolvedValue({
      ok: true,
      settings: {
        ...DEFAULT_USER_SETTINGS,
        selectionToolbarActions: [
          { id: 'save', visible: true },
          { id: 'note', visible: true }
        ]
      }
    })
    harness = mountPage()
    await harness.api.loadUserSettings()
    await nextTick()

    expect(harness.api.settingsState.value).toBe('ready')
    expect(harness.api.selectionToolbarActions.value).toEqual([
      { id: 'save', visible: true },
      { id: 'find', visible: true },
      { id: 'note', visible: true }
    ])
  })

  it('失败路径：SETTINGS_READ_FAILED → error + 诚实文案 key，不假装 ready', async () => {
    fetchUserSettingsMock.mockResolvedValue({
      ok: false,
      errorCode: 'SETTINGS_READ_FAILED',
      error: 'storage.get failed'
    })
    harness = mountPage()
    await harness.api.loadUserSettings()
    await nextTick()

    expect(harness.api.settingsState.value).toBe('error')
    expect(harness.api.settingsError.value).toBe('SETTINGS_READ_FAILED')
    expect(harness.api.selectionToolbarActionsDisabled.value).toBe(true)
  })
})
