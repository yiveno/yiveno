import { beforeEach, describe, expect, it, vi } from 'vitest'

const {
  getAccountBindingMock,
  getOrCreateLocalProfileMock,
  purgeDeviceLocalVaultMock,
  getSyncPrefsMock,
  patchSyncPrefsMock,
  resetSyncPrefsToDefaultMock,
  ensureMemoryCloudSyncAlarmMock,
  updateUserSettingsMock,
  syncListenersMock,
  clearRecallOutcomePairsMock,
  clearRecallTelemetryEventsMock,
  resetChromeBookmarkImportAfterLocalClearMock,
  clearChromeBookmarkDeleteTombstonesMock,
  invalidateBookmarkSyncAlignmentCacheMock
} = vi.hoisted(() => ({
  getAccountBindingMock: vi.fn(),
  getOrCreateLocalProfileMock: vi.fn(),
  purgeDeviceLocalVaultMock: vi.fn(),
  getSyncPrefsMock: vi.fn(),
  patchSyncPrefsMock: vi.fn(),
  resetSyncPrefsToDefaultMock: vi.fn(async () => ({ enabled: false })),
  ensureMemoryCloudSyncAlarmMock: vi.fn(),
  updateUserSettingsMock: vi.fn(),
  syncListenersMock: vi.fn(),
  clearRecallOutcomePairsMock: vi.fn(),
  clearRecallTelemetryEventsMock: vi.fn(),
  resetChromeBookmarkImportAfterLocalClearMock: vi.fn(),
  clearChromeBookmarkDeleteTombstonesMock: vi.fn(),
  invalidateBookmarkSyncAlignmentCacheMock: vi.fn()
}))

vi.mock('@/infrastructure/identity/local-profile-service', () => ({
  getAccountBinding: getAccountBindingMock,
  getOrCreateLocalProfile: getOrCreateLocalProfileMock,
  getCurrentOwnerId: vi.fn(async () => 'local-1'),
  clearAccountBinding: vi.fn(),
  setAccountBinding: vi.fn()
}))

vi.mock('@/application/identity/purge-device-local-vault', () => ({
  purgeDeviceLocalVault: purgeDeviceLocalVaultMock
}))

vi.mock('@/application/identity/purge-owner-local-data', () => ({
  purgeOwnerLocalData: vi.fn()
}))

vi.mock('@/infrastructure/identity/sync-prefs-service', () => ({
  getSyncPrefs: getSyncPrefsMock,
  patchSyncPrefs: patchSyncPrefsMock,
  resetSyncPrefsToDefault: resetSyncPrefsToDefaultMock
}))

vi.mock('@/infrastructure/identity/residual-provenance-service', () => ({
  clearSignOutRemapMarker: vi.fn(async () => undefined),
  clearAllResidualProvenance: vi.fn(async () => undefined),
  clearResidualProvenanceForOwners: vi.fn(async () => undefined),
  getSignOutRemapMarker: vi.fn(async () => null),
  writeSignOutRemapMarker: vi.fn(async () => undefined),
  recordResidualProvenance: vi.fn(async () => undefined)
}))

vi.mock('@/infrastructure/sync/memory-cloud-sync-alarm', () => ({
  ensureMemoryCloudSyncAlarm: ensureMemoryCloudSyncAlarmMock
}))

vi.mock('@/infrastructure/settings/user-settings-service', () => ({
  updateUserSettings: updateUserSettingsMock,
  getUserSettings: vi.fn()
}))

vi.mock('@/background/listeners/chrome-bookmark-sync', () => ({
  syncChromeBookmarkSyncListenersWithSyncSetting: syncListenersMock
}))

vi.mock('@/application/capture/import-chrome-bookmarks-service', () => ({
  resetChromeBookmarkImportAfterLocalClear: resetChromeBookmarkImportAfterLocalClearMock
}))

vi.mock('@/application/memory/bookmark-sync-alignment-cache', () => ({
  invalidateBookmarkSyncAlignmentCache: invalidateBookmarkSyncAlignmentCacheMock
}))

vi.mock('@/infrastructure/storage/chrome-bookmark-delete-tombstone-storage', () => ({
  clearChromeBookmarkDeleteTombstones: clearChromeBookmarkDeleteTombstonesMock
}))

vi.mock('@/infrastructure/storage/recall-outcome-pairs-storage', () => ({
  clearRecallOutcomePairs: clearRecallOutcomePairsMock
}))

vi.mock('@/infrastructure/analytics/recall-telemetry-store', () => ({
  clearRecallTelemetryEvents: clearRecallTelemetryEventsMock
}))

vi.mock('@/infrastructure/storage/memory-vault-revision-storage', () => ({
  bumpMemoryVaultRevision: vi.fn(async () => undefined)
}))

import {
  handleClearLocalMemory,
  handleClearLocalRecallAdaptation
} from '@/background/handlers/account-sync-handler'

describe('handleClearLocalMemory', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    getAccountBindingMock.mockResolvedValue(null)
    getOrCreateLocalProfileMock.mockResolvedValue({
      localProfileId: 'local-1',
      createdAt: '2026-08-07T00:00:00.000Z',
      schemaVersion: 1
    })
    purgeDeviceLocalVaultMock.mockResolvedValue({
      clearedItemCount: 2,
      purgedOwnerIds: ['local-1']
    })
    getSyncPrefsMock.mockResolvedValue({ enabled: false })
    updateUserSettingsMock.mockResolvedValue({
      selectionToolbarEnabled: true,
      aiFeaturesEnabled: true,
      contentExtractEnabled: false,
      linkStatusSweepEnabled: true,
      chromeBookmarkIngestEnabled: false
    })
    syncListenersMock.mockResolvedValue(undefined)
    clearRecallOutcomePairsMock.mockResolvedValue(undefined)
    clearRecallTelemetryEventsMock.mockResolvedValue(undefined)
    resetChromeBookmarkImportAfterLocalClearMock.mockResolvedValue(undefined)
    clearChromeBookmarkDeleteTombstonesMock.mockResolvedValue(undefined)
  })

  it('清除本机条目并关闭书签灌库，不依赖 Chrome bookmarks API', async () => {
    const response = await handleClearLocalMemory()
    expect(response).toEqual({
      ok: true,
      ownerId: 'local-1',
      clearedCount: 2,
      bookmarkIngestDisabled: true,
      syncDisabled: false
    })
    expect(purgeDeviceLocalVaultMock).toHaveBeenCalledOnce()
    // 本路径不得碰 chrome.bookmarks（软断言：测试环境未挂 bookmarks API）
    expect((globalThis as { chrome?: { bookmarks?: unknown } }).chrome?.bookmarks).toBeUndefined()
    expect(updateUserSettingsMock).toHaveBeenCalledWith({
      chromeBookmarkIngestEnabled: false,
      chromeBookmarkSyncEnabled: false
    })
    expect(syncListenersMock).toHaveBeenCalledWith(false)
    expect(resetChromeBookmarkImportAfterLocalClearMock).toHaveBeenCalledOnce()
    expect(invalidateBookmarkSyncAlignmentCacheMock).toHaveBeenCalledOnce()
    expect(clearChromeBookmarkDeleteTombstonesMock).toHaveBeenCalledOnce()
    expect(resetSyncPrefsToDefaultMock).toHaveBeenCalledOnce()
    expect(patchSyncPrefsMock).not.toHaveBeenCalled()
  })

  it('CLEAR_LOCAL_MEMORY 清书签删除墓碑；不调云端删除', async () => {
    await handleClearLocalMemory()
    expect(clearChromeBookmarkDeleteTombstonesMock).toHaveBeenCalledOnce()
    expect(resetChromeBookmarkImportAfterLocalClearMock).toHaveBeenCalledOnce()
    expect(purgeDeviceLocalVaultMock).toHaveBeenCalledOnce()
  })

  it('CLEAR_LOCAL_RECALL_ADAPTATION 不走 purgeDeviceLocalVault', async () => {
    await handleClearLocalRecallAdaptation()
    expect(purgeDeviceLocalVaultMock).not.toHaveBeenCalled()
  })

  it('同步开着时一并关闭同步并物理清水位', async () => {
    getSyncPrefsMock.mockResolvedValue({ enabled: true })
    ensureMemoryCloudSyncAlarmMock.mockResolvedValue(undefined)

    const response = await handleClearLocalMemory()
    expect(response.ok).toBe(true)
    if (response.ok) {
      expect(response.syncDisabled).toBe(true)
    }
    expect(resetSyncPrefsToDefaultMock).toHaveBeenCalledOnce()
    expect(patchSyncPrefsMock).not.toHaveBeenCalled()
    expect(ensureMemoryCloudSyncAlarmMock).toHaveBeenCalledWith(false)
  })
})

describe('handleClearLocalRecallAdaptation', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    clearRecallOutcomePairsMock.mockResolvedValue(undefined)
    clearRecallTelemetryEventsMock.mockResolvedValue(undefined)
  })

  it('仅清 Outcome 对与 TTE 环，不碰金库', async () => {
    const response = await handleClearLocalRecallAdaptation()
    expect(response).toEqual({
      ok: true,
      outcomePairsCleared: true,
      telemetryCleared: true
    })
    expect(clearRecallOutcomePairsMock).toHaveBeenCalledOnce()
    expect(clearRecallTelemetryEventsMock).toHaveBeenCalledOnce()
    expect(purgeDeviceLocalVaultMock).not.toHaveBeenCalled()
  })
})
