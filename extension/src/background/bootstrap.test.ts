import { beforeEach, describe, expect, it, vi } from 'vitest'

const {
  scheduleColdStartPipelineMock,
  ensureSidePanelOpensOnActionClickMock,
  getCurrentOwnerIdMock,
  getOrCreateLocalProfileMock,
  initializeMemoryDatabaseMock,
  syncChromeBookmarkSyncListenersWithSyncSettingMock,
  registerContextMenuListenersMock,
  registerOmniboxListenersMock,
  registerCommandListenersMock,
  registerSelectionToolbarKeepaliveListenerMock,
  ensureDeviceSessionReadyMock,
  getUserSettingsMock,
  initUiLocaleFromSettingsMock,
  loadUiLocaleCatalogIfNeededMock,
  refreshClueLlmCompleterFromDevConfigMock,
  ensureExtensionUninstallFeedbackUrlMock,
  tabsCreateMock
} = vi.hoisted(() => ({
  scheduleColdStartPipelineMock: vi.fn(),
  ensureSidePanelOpensOnActionClickMock: vi.fn(async () => undefined),
  getCurrentOwnerIdMock: vi.fn(async () => 'owner-1'),
  getOrCreateLocalProfileMock: vi.fn(async () => ({
    localProfileId: 'profile-1',
    createdAt: '2026-07-22T05:00:00.000Z',
    schemaVersion: 1
  })),
  initializeMemoryDatabaseMock: vi.fn(async () => undefined),
  syncChromeBookmarkSyncListenersWithSyncSettingMock: vi.fn(async () => undefined),
  registerContextMenuListenersMock: vi.fn(),
  registerOmniboxListenersMock: vi.fn(),
  registerCommandListenersMock: vi.fn(),
  registerSelectionToolbarKeepaliveListenerMock: vi.fn(),
  ensureDeviceSessionReadyMock: vi.fn(async () => ({
    device: null,
    note: 'no_anonymous_passive'
  })),
  getUserSettingsMock: vi.fn(async () => ({
    chromeBookmarkSyncEnabled: false,
    uiLocalePreference: 'system'
  })),
  initUiLocaleFromSettingsMock: vi.fn(async () => 'en'),
  loadUiLocaleCatalogIfNeededMock: vi.fn(async () => undefined),
  refreshClueLlmCompleterFromDevConfigMock: vi.fn(async () => undefined),
  ensureExtensionUninstallFeedbackUrlMock: vi.fn(async () => undefined),
  tabsCreateMock: vi.fn()
}))

vi.mock('@/application/onboarding/cold-start-pipeline-service', () => ({
  scheduleColdStartPipeline: scheduleColdStartPipelineMock
}))

vi.mock('@/infrastructure/browser/side-panel', () => ({
  ensureSidePanelOpensOnActionClick: ensureSidePanelOpensOnActionClickMock
}))

vi.mock('@/background/listeners/chrome-bookmark-sync', () => ({
  syncChromeBookmarkSyncListenersWithSyncSetting: syncChromeBookmarkSyncListenersWithSyncSettingMock
}))

vi.mock('@/background/listeners/context-menu', () => ({
  registerContextMenuListeners: registerContextMenuListenersMock
}))

vi.mock('@/background/listeners/omnibox', () => ({
  registerOmniboxListeners: registerOmniboxListenersMock
}))

vi.mock('@/background/listeners/commands', () => ({
  registerCommandListeners: registerCommandListenersMock
}))

vi.mock('@/background/listeners/selection-toolbar-keepalive', () => ({
  registerSelectionToolbarKeepaliveListener: registerSelectionToolbarKeepaliveListenerMock
}))

vi.mock('@/infrastructure/identity/local-profile-service', () => ({
  getCurrentOwnerId: getCurrentOwnerIdMock,
  getOrCreateLocalProfile: getOrCreateLocalProfileMock
}))

vi.mock('@/infrastructure/indexeddb/memory-db', () => ({
  initializeMemoryDatabase: initializeMemoryDatabaseMock
}))

vi.mock('@/background/listeners/memory-cloud-sync-alarm', () => ({
  registerMemoryCloudSyncAlarmListener: vi.fn()
}))

vi.mock('@/background/listeners/chrome-bookmark-repair-alarm', () => ({
  registerChromeBookmarkRepairAlarmListener: vi.fn()
}))

vi.mock('@/background/listeners/dreaming-alarm', () => ({
  registerDreamingAlarmListener: vi.fn()
}))

vi.mock('@/background/listeners/link-status-sweep-alarm', () => ({
  registerLinkStatusSweepAlarmListener: vi.fn()
}))

vi.mock('@/background/listeners/excerpt-media-fetch-alarm', () => ({
  registerExcerptMediaFetchAlarmListener: vi.fn()
}))

vi.mock('@/background/listeners/media-upload-alarm', () => ({
  registerMediaUploadAlarmListener: vi.fn()
}))

vi.mock('@/background/listeners/media-download-alarm', () => ({
  registerMediaDownloadAlarmListener: vi.fn()
}))

vi.mock('@/application/recall/refresh-clue-llm-completer', () => ({
  refreshClueLlmCompleterFromDevConfig: refreshClueLlmCompleterFromDevConfigMock
}))

vi.mock('@/infrastructure/auth/extension-uninstall-url', () => ({
  ensureExtensionUninstallFeedbackUrl: ensureExtensionUninstallFeedbackUrlMock
}))

vi.mock('@/infrastructure/auth/ensure-device-session-ready', () => ({
  ensureDeviceSessionReady: ensureDeviceSessionReadyMock
}))

vi.mock('@/infrastructure/settings/user-settings-service', () => ({
  getUserSettings: getUserSettingsMock
}))

vi.mock('@/infrastructure/i18n/t', () => ({
  initUiLocaleFromSettings: initUiLocaleFromSettingsMock,
  loadUiLocaleCatalogIfNeeded: loadUiLocaleCatalogIfNeededMock
}))

import {
  ensureBackgroundBootstrapped,
  resetBackgroundBootstrapForTests
} from '@/background/bootstrap'

describe('ensureBackgroundBootstrapped', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    resetBackgroundBootstrapForTests()
    // clearAllMocks 不重置 implementation；挂起的 deferredGate mock 会泄漏到下一用例
    getUserSettingsMock.mockResolvedValue({
      chromeBookmarkSyncEnabled: false,
      uiLocalePreference: 'system'
    })
    initUiLocaleFromSettingsMock.mockResolvedValue('en')
    loadUiLocaleCatalogIfNeededMock.mockResolvedValue(undefined)
    ensureDeviceSessionReadyMock.mockResolvedValue({
      device: null,
      note: 'no_anonymous_passive'
    })
    refreshClueLlmCompleterFromDevConfigMock.mockResolvedValue(undefined)
    ensureExtensionUninstallFeedbackUrlMock.mockResolvedValue(undefined)
    ensureSidePanelOpensOnActionClickMock.mockResolvedValue(undefined)
    initializeMemoryDatabaseMock.mockResolvedValue(undefined)
    syncChromeBookmarkSyncListenersWithSyncSettingMock.mockResolvedValue(undefined)
    vi.stubGlobal('chrome', {
      tabs: { create: tabsCreateMock },
      runtime: { id: 'ext-bootstrap-test' },
      storage: {
        local: { get: vi.fn(async () => ({})), set: vi.fn(), remove: vi.fn() }
      },
      i18n: { getUILanguage: () => 'en', getMessage: () => '' }
    })
  })

  it('并发调用只 bootstrap 一次', async () => {
    await Promise.all([ensureBackgroundBootstrapped(), ensureBackgroundBootstrapped()])

    expect(ensureSidePanelOpensOnActionClickMock).toHaveBeenCalledTimes(1)
    expect(initializeMemoryDatabaseMock).toHaveBeenCalledTimes(1)
    expect(syncChromeBookmarkSyncListenersWithSyncSettingMock).toHaveBeenCalledTimes(1)
    expect(registerContextMenuListenersMock).toHaveBeenCalledTimes(1)
    expect(registerOmniboxListenersMock).toHaveBeenCalledTimes(1)
    expect(registerCommandListenersMock).toHaveBeenCalledTimes(1)
    expect(registerSelectionToolbarKeepaliveListenerMock).toHaveBeenCalledTimes(1)
  })

  it('USER_SETTINGS 只读一次，并把 sync 开关传给书签监听同步', async () => {
    getUserSettingsMock.mockResolvedValue({
      chromeBookmarkSyncEnabled: true,
      uiLocalePreference: 'zh_CN'
    })
    await ensureBackgroundBootstrapped()
    expect(getUserSettingsMock).toHaveBeenCalledTimes(1)
    expect(initUiLocaleFromSettingsMock).toHaveBeenCalledWith({
      settings: expect.objectContaining({ chromeBookmarkSyncEnabled: true }),
      loadCatalog: false
    })
    expect(syncChromeBookmarkSyncListenersWithSyncSettingMock).toHaveBeenCalledWith(true)
  })

  it('必需步完成后即解锁；延后步（device / locale catalog / uninstall）不阻塞', async () => {
    let releaseDeferred!: () => void
    const deferredGate = new Promise<void>(resolve => {
      releaseDeferred = resolve
    })
    // 延后步第一项挂起 → 后续 device / cold-start 尚未执行
    ensureExtensionUninstallFeedbackUrlMock.mockImplementation(async () => {
      await deferredGate
    })
    loadUiLocaleCatalogIfNeededMock.mockImplementation(async () => {
      await deferredGate
    })
    ensureDeviceSessionReadyMock.mockImplementation(async () => {
      await deferredGate
      return { device: null, note: 'no_anonymous_passive' }
    })
    refreshClueLlmCompleterFromDevConfigMock.mockImplementation(async () => {
      await deferredGate
    })

    const essentialDone = ensureBackgroundBootstrapped()
    // 延后步仍挂起时，必需步 promise 应已 resolve（消息可处理）
    await expect(essentialDone).resolves.toBeUndefined()
    expect(initializeMemoryDatabaseMock).toHaveBeenCalledTimes(1)
    expect(ensureExtensionUninstallFeedbackUrlMock).toHaveBeenCalled()
    expect(ensureDeviceSessionReadyMock).not.toHaveBeenCalled()
    expect(scheduleColdStartPipelineMock).not.toHaveBeenCalled()

    releaseDeferred()
    await vi.waitFor(() => {
      expect(scheduleColdStartPipelineMock).toHaveBeenCalledTimes(1)
      expect(loadUiLocaleCatalogIfNeededMock).toHaveBeenCalledTimes(1)
      expect(ensureDeviceSessionReadyMock).toHaveBeenCalled()
      expect(refreshClueLlmCompleterFromDevConfigMock).toHaveBeenCalledWith({
        settings: expect.objectContaining({ chromeBookmarkSyncEnabled: false })
      })
    })
  })

  it('启动时调度冷启动 pipeline（延后步）', async () => {
    await ensureBackgroundBootstrapped()
    await vi.waitFor(() => {
      expect(scheduleColdStartPipelineMock).toHaveBeenCalledTimes(1)
    })
  })

  it('无会话时 bootstrap 完成且 passive ensure，不打开 Turnstile 页', async () => {
    await ensureBackgroundBootstrapped()
    await vi.waitFor(() => {
      expect(ensureDeviceSessionReadyMock).toHaveBeenCalled()
    })
    expect(tabsCreateMock).not.toHaveBeenCalled()
  })

  it('bootstrap 失败后清空 promise，下次调用可重试', async () => {
    initializeMemoryDatabaseMock.mockRejectedValueOnce(new Error('idb_open_failed'))
    await expect(ensureBackgroundBootstrapped()).rejects.toThrow('idb_open_failed')
    initializeMemoryDatabaseMock.mockResolvedValueOnce(undefined)
    await ensureBackgroundBootstrapped()
    expect(initializeMemoryDatabaseMock).toHaveBeenCalledTimes(2)
  })
})
