import { beforeEach, describe, expect, it, vi } from 'vitest'

const {
  getUserSettingsMock,
  updateUserSettingsMock,
  ensureChromeBookmarksImportedMock,
  refreshClueLlmCompleterFromDevConfigMock,
  syncChromeBookmarkSyncListenersWithSyncSettingMock,
  ensureLinkStatusSweepAlarmMock,
  ensureBehaviorHistoryRefreshAlarmMock,
  cancelBehaviorHistoryImportMock,
  resolveHostedQuotaMock,
  getWorkerApiAccessTokenMock,
  readBrowserOnlineMock,
  clearBookmarkImportDecisionMock,
  writeBookmarkImportSkippedMock,
  invalidateChromeBookmarkRepairCompletionMock
} = vi.hoisted(() => ({
  getUserSettingsMock: vi.fn(),
  updateUserSettingsMock: vi.fn(),
  ensureChromeBookmarksImportedMock: vi.fn(async () => undefined),
  refreshClueLlmCompleterFromDevConfigMock: vi.fn(async () => undefined),
  syncChromeBookmarkSyncListenersWithSyncSettingMock: vi.fn(async () => undefined),
  ensureLinkStatusSweepAlarmMock: vi.fn(async () => undefined),
  ensureBehaviorHistoryRefreshAlarmMock: vi.fn(async () => undefined),
  cancelBehaviorHistoryImportMock: vi.fn(async () => null),
  resolveHostedQuotaMock: vi.fn(),
  getWorkerApiAccessTokenMock: vi.fn(),
  readBrowserOnlineMock: vi.fn(() => true),
  clearBookmarkImportDecisionMock: vi.fn(async () => undefined),
  writeBookmarkImportSkippedMock: vi.fn(async () => undefined),
  invalidateChromeBookmarkRepairCompletionMock: vi.fn(async () => undefined)
}))

vi.mock('@/infrastructure/settings/user-settings-service', () => ({
  getUserSettings: getUserSettingsMock,
  updateUserSettings: updateUserSettingsMock
}))

vi.mock('@/application/recall/refresh-clue-llm-completer', () => ({
  refreshClueLlmCompleterFromDevConfig: refreshClueLlmCompleterFromDevConfigMock
}))

vi.mock('@/application/capture/import-chrome-bookmarks-service', () => ({
  ensureChromeBookmarksImported: ensureChromeBookmarksImportedMock
}))

vi.mock('@/application/capture/chrome-bookmark-sync-service', () => ({
  invalidateChromeBookmarkRepairCompletion: invalidateChromeBookmarkRepairCompletionMock
}))

vi.mock('@/background/listeners/chrome-bookmark-sync', () => ({
  syncChromeBookmarkSyncListenersWithSyncSetting: syncChromeBookmarkSyncListenersWithSyncSettingMock
}))

vi.mock('@/infrastructure/sync/link-status-sweep-alarm', () => ({
  ensureLinkStatusSweepAlarm: ensureLinkStatusSweepAlarmMock
}))

vi.mock('@/infrastructure/sync/behavior-history-refresh-alarm', () => ({
  ensureBehaviorHistoryRefreshAlarm: ensureBehaviorHistoryRefreshAlarmMock
}))

vi.mock('@/application/behavior/import-behavior-history-service', () => ({
  cancelBehaviorHistoryImport: cancelBehaviorHistoryImportMock
}))

vi.mock('@/infrastructure/data-service/hosted-quota-service', () => ({
  resolveHostedQuota: (...args: unknown[]) => resolveHostedQuotaMock(...args),
  toHostedQuotaClientSnapshot: (data: unknown) => data
}))

vi.mock('@/infrastructure/identity/worker-api-access-token', () => ({
  getWorkerApiAccessToken: getWorkerApiAccessTokenMock
}))

vi.mock('@/infrastructure/browser/browser-online', () => ({
  readBrowserOnline: readBrowserOnlineMock
}))

vi.mock('@/infrastructure/storage/bookmark-import-decision-storage', () => ({
  clearBookmarkImportDecision: clearBookmarkImportDecisionMock,
  writeBookmarkImportSkipped: writeBookmarkImportSkippedMock
}))

import {
  handleGetAiHostedQuota,
  handleGetUserSettings,
  handleUpdateUserSettings
} from '@/background/handlers/settings-handler'

const fullSettings = {
  selectionToolbarEnabled: true,
  selectionToolbarActions: [
    { id: 'save' as const, visible: true },
    { id: 'find' as const, visible: true },
    { id: 'note' as const, visible: true }
  ],
  aiFeaturesEnabled: true,
  contentExtractEnabled: false,
  linkStatusSweepEnabled: true,
  chromeBookmarkIngestEnabled: true,
  chromeBookmarkSyncEnabled: false,
  mcpReadOnlyEnabled: false,
  recallOutcomePairSoftAdjustEnabled: true,
  dualThreadLocalLearningEnabled: false,
  dualThreadContributeAggregatesEnabled: false,
  behaviorHistoryEnabled: false,
  uiLocalePreference: 'system' as const,
  colorModePreference: 'system' as const,
  accentPreference: 'sage' as const,
  interfaceAnimationPreference: 'system' as const,
  voiceRecallOpenEnabled: true,
  captureEchoEnabled: true,
  voiceResultNotificationEnabled: true,
  selectionAutoTitleEnabled: true
}

const hostedQuotaSnapshot = {
  model: 'm',
  tier: 'free' as const,
  used: 1,
  limit: 60,
  remaining: 59,
  dailyUsed: 1,
  dailyLimit: 20,
  dailyRemaining: 19,
  monthKey: '2026-11'
}

describe('settings-handler', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    getUserSettingsMock.mockResolvedValue(fullSettings)
    readBrowserOnlineMock.mockReturnValue(true)
  })

  it('handleGetUserSettings 返回当前设置', async () => {
    const response = await handleGetUserSettings()
    expect(response).toEqual({
      ok: true,
      settings: fullSettings
    })
  })

  it('handleUpdateUserSettings：旧总开关 false → 全取消保序并派生', async () => {
    getUserSettingsMock.mockResolvedValue(fullSettings)
    const hiddenActions = [
      { id: 'save' as const, visible: false },
      { id: 'find' as const, visible: false },
      { id: 'note' as const, visible: false }
    ]
    updateUserSettingsMock.mockResolvedValue({
      ...fullSettings,
      selectionToolbarEnabled: false,
      selectionToolbarActions: hiddenActions
    })

    const response = await handleUpdateUserSettings({ selectionToolbarEnabled: false })
    expect(response).toEqual({
      ok: true,
      settings: {
        ...fullSettings,
        selectionToolbarEnabled: false,
        selectionToolbarActions: hiddenActions
      }
    })
    expect(updateUserSettingsMock).toHaveBeenCalledWith({
      selectionToolbarActions: hiddenActions,
      selectionToolbarEnabled: false
    })
    expect(ensureChromeBookmarksImportedMock).not.toHaveBeenCalled()
    expect(syncChromeBookmarkSyncListenersWithSyncSettingMock).not.toHaveBeenCalled()
  })

  it('划选动作合法写入；丢弃未知 id；缺 find 插第二位；派生 enabled', async () => {
    updateUserSettingsMock.mockResolvedValue({
      ...fullSettings,
      selectionToolbarEnabled: true,
      selectionToolbarActions: [
        { id: 'note', visible: true },
        { id: 'find', visible: true },
        { id: 'save', visible: false }
      ]
    })

    const response = await handleUpdateUserSettings({
      selectionToolbarActions: [
        { id: 'note', visible: true },
        { id: 'copy', visible: true },
        { id: 'save', visible: false }
      ]
    })
    expect(response.ok).toBe(true)
    expect(updateUserSettingsMock).toHaveBeenCalledWith({
      selectionToolbarActions: [
        { id: 'note', visible: true },
        { id: 'find', visible: true },
        { id: 'save', visible: false }
      ],
      selectionToolbarEnabled: true
    })
  })

  it('划选动作全关允许写入并派生 enabled=false', async () => {
    updateUserSettingsMock.mockResolvedValue({
      ...fullSettings,
      selectionToolbarEnabled: false,
      selectionToolbarActions: [
        { id: 'save', visible: false },
        { id: 'find', visible: false },
        { id: 'note', visible: false }
      ]
    })
    const response = await handleUpdateUserSettings({
      selectionToolbarActions: [
        { id: 'save', visible: false },
        { id: 'find', visible: false },
        { id: 'note', visible: false }
      ]
    })
    expect(response.ok).toBe(true)
    expect(updateUserSettingsMock).toHaveBeenCalledWith({
      selectionToolbarActions: [
        { id: 'save', visible: false },
        { id: 'find', visible: false },
        { id: 'note', visible: false }
      ],
      selectionToolbarEnabled: false
    })
  })

  it('批4：单独传 ingest 被忽略，不写库、不 ensure、不挂监听', async () => {
    updateUserSettingsMock.mockResolvedValue({ ...fullSettings })

    const response = await handleUpdateUserSettings({ chromeBookmarkIngestEnabled: true })
    expect(response.ok).toBe(true)
    expect(updateUserSettingsMock).toHaveBeenCalledWith({})
    expect(ensureChromeBookmarksImportedMock).not.toHaveBeenCalled()
    expect(clearBookmarkImportDecisionMock).not.toHaveBeenCalled()
    expect(writeBookmarkImportSkippedMock).not.toHaveBeenCalled()
    expect(syncChromeBookmarkSyncListenersWithSyncSettingMock).not.toHaveBeenCalled()
  })

  it('批4：单独关 ingest 被忽略，不写跳过、不 ensure', async () => {
    updateUserSettingsMock.mockResolvedValue({ ...fullSettings })

    const response = await handleUpdateUserSettings({ chromeBookmarkIngestEnabled: false })
    expect(response.ok).toBe(true)
    expect(updateUserSettingsMock).toHaveBeenCalledWith({})
    expect(writeBookmarkImportSkippedMock).not.toHaveBeenCalled()
    expect(ensureChromeBookmarksImportedMock).not.toHaveBeenCalled()
  })

  it('开启书签同步时挂监听并 ensure；连带置 ingest', async () => {
    getUserSettingsMock.mockResolvedValue({
      ...fullSettings,
      chromeBookmarkIngestEnabled: false,
      chromeBookmarkSyncEnabled: false
    })
    updateUserSettingsMock.mockResolvedValue({
      ...fullSettings,
      chromeBookmarkIngestEnabled: true,
      chromeBookmarkSyncEnabled: true
    })

    const response = await handleUpdateUserSettings({ chromeBookmarkSyncEnabled: true })
    expect(response.ok).toBe(true)
    expect(updateUserSettingsMock).toHaveBeenCalledWith({
      chromeBookmarkSyncEnabled: true,
      chromeBookmarkIngestEnabled: true
    })
    expect(syncChromeBookmarkSyncListenersWithSyncSettingMock).toHaveBeenCalledWith(true)
    expect(clearBookmarkImportDecisionMock).toHaveBeenCalledTimes(1)
    expect(ensureChromeBookmarksImportedMock).toHaveBeenCalledTimes(1)
  })

  it('关闭书签同步时连带关 ingest、卸载监听且不触发 ensure', async () => {
    getUserSettingsMock.mockResolvedValue({
      ...fullSettings,
      chromeBookmarkIngestEnabled: true,
      chromeBookmarkSyncEnabled: true
    })
    updateUserSettingsMock.mockResolvedValue({
      ...fullSettings,
      chromeBookmarkIngestEnabled: false,
      chromeBookmarkSyncEnabled: false
    })

    const response = await handleUpdateUserSettings({ chromeBookmarkSyncEnabled: false })
    expect(response.ok).toBe(true)
    expect(updateUserSettingsMock).toHaveBeenCalledWith({
      chromeBookmarkSyncEnabled: false,
      chromeBookmarkIngestEnabled: false
    })
    expect(syncChromeBookmarkSyncListenersWithSyncSettingMock).toHaveBeenCalledWith(false)
    expect(ensureChromeBookmarksImportedMock).not.toHaveBeenCalled()
    expect(writeBookmarkImportSkippedMock).toHaveBeenCalledTimes(1)
    expect(invalidateChromeBookmarkRepairCompletionMock).toHaveBeenCalledTimes(1)
  })

  it('可关闭本机 Outcome 软调且不触其它副作用', async () => {
    updateUserSettingsMock.mockResolvedValue({
      ...fullSettings,
      recallOutcomePairSoftAdjustEnabled: false
    })

    const response = await handleUpdateUserSettings({
      recallOutcomePairSoftAdjustEnabled: false
    })
    expect(response).toEqual({
      ok: true,
      settings: { ...fullSettings, recallOutcomePairSoftAdjustEnabled: false }
    })
    expect(updateUserSettingsMock).toHaveBeenCalledWith({
      recallOutcomePairSoftAdjustEnabled: false
    })
    expect(refreshClueLlmCompleterFromDevConfigMock).not.toHaveBeenCalled()
    expect(syncChromeBookmarkSyncListenersWithSyncSettingMock).not.toHaveBeenCalled()
  })

  it('界面动画 patch off → response.settings.interfaceAnimationPreference 为 off', async () => {
    updateUserSettingsMock.mockResolvedValue({
      ...fullSettings,
      interfaceAnimationPreference: 'off'
    })

    const response = await handleUpdateUserSettings({ interfaceAnimationPreference: 'off' })
    expect(response.ok).toBe(true)
    if (!response.ok) {
      return
    }
    expect(response.settings.interfaceAnimationPreference).toBe('off')
    expect(updateUserSettingsMock).toHaveBeenCalledWith({
      interfaceAnimationPreference: 'off'
    })
  })

  it('置 true 未授权不持久化 true 且不挂闹钟', async () => {
    vi.stubGlobal('chrome', {
      permissions: { contains: vi.fn(async () => false) }
    })
    updateUserSettingsMock.mockResolvedValue({
      ...fullSettings,
      behaviorHistoryEnabled: false
    })

    const response = await handleUpdateUserSettings({ behaviorHistoryEnabled: true })
    expect(response.ok).toBe(true)
    expect(updateUserSettingsMock).toHaveBeenCalledWith({ behaviorHistoryEnabled: false })
    expect(ensureBehaviorHistoryRefreshAlarmMock).toHaveBeenCalledWith(false)
    expect(cancelBehaviorHistoryImportMock).toHaveBeenCalled()
  })

  it('置 true 已授权挂闹钟', async () => {
    vi.stubGlobal('chrome', {
      permissions: { contains: vi.fn(async () => true) }
    })
    updateUserSettingsMock.mockResolvedValue({
      ...fullSettings,
      behaviorHistoryEnabled: true
    })

    const response = await handleUpdateUserSettings({ behaviorHistoryEnabled: true })
    expect(response.ok).toBe(true)
    expect(updateUserSettingsMock).toHaveBeenCalledWith({ behaviorHistoryEnabled: true })
    expect(ensureBehaviorHistoryRefreshAlarmMock).toHaveBeenCalledWith(true)
    expect(cancelBehaviorHistoryImportMock).not.toHaveBeenCalled()
  })

  it('置 false 清闹钟并取消在途', async () => {
    updateUserSettingsMock.mockResolvedValue({
      ...fullSettings,
      behaviorHistoryEnabled: false
    })

    const response = await handleUpdateUserSettings({ behaviorHistoryEnabled: false })
    expect(response.ok).toBe(true)
    expect(updateUserSettingsMock).toHaveBeenCalledWith({ behaviorHistoryEnabled: false })
    expect(ensureBehaviorHistoryRefreshAlarmMock).toHaveBeenCalledWith(false)
    expect(cancelBehaviorHistoryImportMock).toHaveBeenCalled()
  })

  describe('handleGetAiHostedQuota', () => {
    it('无 token → AI_HOSTED_QUOTA_AUTH_REQUIRED', async () => {
      getWorkerApiAccessTokenMock.mockResolvedValue(null)
      const response = await handleGetAiHostedQuota()
      expect(response).toEqual({ ok: false, errorCode: 'AI_HOSTED_QUOTA_AUTH_REQUIRED' })
      expect(resolveHostedQuotaMock).not.toHaveBeenCalled()
    })

    it('成功 → ok 与 quota', async () => {
      getWorkerApiAccessTokenMock.mockResolvedValue('tok')
      resolveHostedQuotaMock.mockResolvedValue({
        data: hostedQuotaSnapshot,
        networked: true,
        backgroundRefreshScheduled: false,
        envelope: { data: hostedQuotaSnapshot }
      })
      const response = await handleGetAiHostedQuota()
      expect(response).toEqual({ ok: true, quota: hostedQuotaSnapshot })
      expect(resolveHostedQuotaMock).toHaveBeenCalledOnce()
    })

    it('client 拒绝且在线 → AI_HOSTED_QUOTA_FAILED', async () => {
      getWorkerApiAccessTokenMock.mockResolvedValue('tok')
      readBrowserOnlineMock.mockReturnValue(true)
      resolveHostedQuotaMock.mockRejectedValue(new Error('network_error'))
      const response = await handleGetAiHostedQuota()
      expect(response).toEqual({
        ok: false,
        errorCode: 'AI_HOSTED_QUOTA_FAILED',
        error: 'network_error'
      })
    })

    it('client 拒绝且离线 → AI_HOSTED_QUOTA_OFFLINE', async () => {
      getWorkerApiAccessTokenMock.mockResolvedValue('tok')
      readBrowserOnlineMock.mockReturnValue(false)
      resolveHostedQuotaMock.mockRejectedValue(new Error('network_error'))
      const response = await handleGetAiHostedQuota()
      expect(response).toEqual({
        ok: false,
        errorCode: 'AI_HOSTED_QUOTA_OFFLINE',
        error: 'network_error'
      })
    })
  })
})
