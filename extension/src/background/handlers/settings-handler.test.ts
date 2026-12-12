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
  fetchHostedQuotaMock,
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
  fetchHostedQuotaMock: vi.fn(),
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

vi.mock('@/infrastructure/ai/hosted-quota-api-client', () => ({
  fetchHostedQuota: fetchHostedQuotaMock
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
  voiceRecallOpenEnabled: true,
  captureEchoEnabled: true,
  voiceResultNotificationEnabled: true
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

  it('handleUpdateUserSettings 校验并写入', async () => {
    updateUserSettingsMock.mockResolvedValue({
      ...fullSettings,
      selectionToolbarEnabled: false
    })

    const response = await handleUpdateUserSettings({ selectionToolbarEnabled: false })
    expect(response).toEqual({
      ok: true,
      settings: { ...fullSettings, selectionToolbarEnabled: false }
    })
    expect(updateUserSettingsMock).toHaveBeenCalledWith({ selectionToolbarEnabled: false })
    expect(ensureChromeBookmarksImportedMock).not.toHaveBeenCalled()
    expect(syncChromeBookmarkSyncListenersWithSyncSettingMock).not.toHaveBeenCalled()
  })

  it('开启书签导入授权时只跑导入不挂监听、不开启 sync，并清跳过标记', async () => {
    updateUserSettingsMock.mockResolvedValue({
      ...fullSettings,
      chromeBookmarkIngestEnabled: true,
      chromeBookmarkSyncEnabled: false
    })

    const response = await handleUpdateUserSettings({ chromeBookmarkIngestEnabled: true })
    expect(response.ok).toBe(true)
    if (!response.ok) {
      return
    }
    expect(updateUserSettingsMock).toHaveBeenCalledWith({ chromeBookmarkIngestEnabled: true })
    expect(updateUserSettingsMock.mock.calls[0]?.[0]).not.toHaveProperty(
      'chromeBookmarkSyncEnabled'
    )
    expect(ensureChromeBookmarksImportedMock).toHaveBeenCalledTimes(1)
    expect(clearBookmarkImportDecisionMock).toHaveBeenCalledTimes(1)
    expect(writeBookmarkImportSkippedMock).not.toHaveBeenCalled()
    expect(syncChromeBookmarkSyncListenersWithSyncSettingMock).not.toHaveBeenCalled()
    expect(response.settings.chromeBookmarkSyncEnabled).toBe(false)
  })

  it('关闭书签导入授权时写跳过标记且不触发导入', async () => {
    updateUserSettingsMock.mockResolvedValue({
      ...fullSettings,
      chromeBookmarkIngestEnabled: false
    })

    const response = await handleUpdateUserSettings({ chromeBookmarkIngestEnabled: false })
    expect(response.ok).toBe(true)
    expect(updateUserSettingsMock).toHaveBeenCalledWith({ chromeBookmarkIngestEnabled: false })
    expect(writeBookmarkImportSkippedMock).toHaveBeenCalledTimes(1)
    expect(clearBookmarkImportDecisionMock).not.toHaveBeenCalled()
    expect(ensureChromeBookmarksImportedMock).not.toHaveBeenCalled()
  })

  it('开启书签同步时挂监听并 ensure；若 ingest 未开则一并置 ingest', async () => {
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
      expect(fetchHostedQuotaMock).not.toHaveBeenCalled()
    })

    it('成功 → ok 与 quota', async () => {
      getWorkerApiAccessTokenMock.mockResolvedValue('tok')
      fetchHostedQuotaMock.mockResolvedValue(hostedQuotaSnapshot)
      const response = await handleGetAiHostedQuota()
      expect(response).toEqual({ ok: true, quota: hostedQuotaSnapshot })
      expect(fetchHostedQuotaMock).toHaveBeenCalledWith('tok')
    })

    it('client 拒绝且在线 → AI_HOSTED_QUOTA_FAILED', async () => {
      getWorkerApiAccessTokenMock.mockResolvedValue('tok')
      readBrowserOnlineMock.mockReturnValue(true)
      fetchHostedQuotaMock.mockRejectedValue(new Error('network_error'))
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
      fetchHostedQuotaMock.mockRejectedValue(new Error('network_error'))
      const response = await handleGetAiHostedQuota()
      expect(response).toEqual({
        ok: false,
        errorCode: 'AI_HOSTED_QUOTA_OFFLINE',
        error: 'network_error'
      })
    })
  })
})
