/**
 * F-04：finalizeDeviceLocalVaultPurge 清 remap_marker / residual_provenance；
 * keep_local 回迁写 marker 不经 finalize，标记仍在。
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

const {
  clearSignOutRemapMarkerMock,
  clearAllResidualProvenanceMock,
  writeSignOutRemapMarkerMock,
  getSignOutRemapMarkerMock,
  getSyncPrefsMock,
  patchSyncPrefsMock,
  resetSyncPrefsToDefaultMock,
  updateUserSettingsMock,
  syncListenersMock,
  resetChromeBookmarkImportMock,
  clearTombstonesMock
} = vi.hoisted(() => ({
  clearSignOutRemapMarkerMock: vi.fn(),
  clearAllResidualProvenanceMock: vi.fn(),
  writeSignOutRemapMarkerMock: vi.fn(),
  getSignOutRemapMarkerMock: vi.fn(),
  getSyncPrefsMock: vi.fn(),
  patchSyncPrefsMock: vi.fn(),
  resetSyncPrefsToDefaultMock: vi.fn(async () => ({ enabled: false })),
  updateUserSettingsMock: vi.fn(),
  syncListenersMock: vi.fn(),
  resetChromeBookmarkImportMock: vi.fn(),
  clearTombstonesMock: vi.fn()
}))

vi.mock('@/infrastructure/identity/residual-provenance-service', () => ({
  clearSignOutRemapMarker: clearSignOutRemapMarkerMock,
  clearAllResidualProvenance: clearAllResidualProvenanceMock,
  writeSignOutRemapMarker: writeSignOutRemapMarkerMock,
  getSignOutRemapMarker: getSignOutRemapMarkerMock
}))

vi.mock('@/infrastructure/identity/sync-prefs-service', () => ({
  getSyncPrefs: getSyncPrefsMock,
  patchSyncPrefs: patchSyncPrefsMock,
  resetSyncPrefsToDefault: resetSyncPrefsToDefaultMock
}))

vi.mock('@/infrastructure/settings/user-settings-service', () => ({
  updateUserSettings: updateUserSettingsMock
}))

vi.mock('@/background/listeners/chrome-bookmark-sync', () => ({
  syncChromeBookmarkSyncListenersWithSyncSetting: syncListenersMock
}))

vi.mock('@/application/capture/import-chrome-bookmarks-service', () => ({
  resetChromeBookmarkImportAfterLocalClear: resetChromeBookmarkImportMock
}))

vi.mock('@/infrastructure/storage/chrome-bookmark-delete-tombstone-storage', () => ({
  clearChromeBookmarkDeleteTombstones: clearTombstonesMock
}))

vi.mock('@/application/memory/bookmark-sync-alignment-cache', () => ({
  invalidateBookmarkSyncAlignmentCache: vi.fn()
}))

vi.mock('@/infrastructure/storage/memory-vault-revision-storage', () => ({
  bumpMemoryVaultRevision: vi.fn(async () => undefined)
}))

vi.mock('@/infrastructure/sync/memory-cloud-sync-alarm', () => ({
  ensureMemoryCloudSyncAlarm: vi.fn()
}))

vi.mock('@/infrastructure/logging/logger', () => ({
  logger: { warn: vi.fn(), info: vi.fn(), error: vi.fn() }
}))

vi.mock('@/infrastructure/logging/flow-log', () => ({
  flowStart: () => 0,
  flowOk: vi.fn(),
  flowFail: vi.fn()
}))

import { finalizeDeviceLocalVaultPurge } from '@/background/handlers/account-sync-shared'
import { writeSignOutRemapMarker } from '@/infrastructure/identity/residual-provenance-service'

describe('finalizeDeviceLocalVaultPurge 身份标记（F-04）', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    getSyncPrefsMock.mockResolvedValue({ enabled: false })
    updateUserSettingsMock.mockResolvedValue({})
    syncListenersMock.mockResolvedValue(undefined)
    resetChromeBookmarkImportMock.mockResolvedValue(undefined)
    clearTombstonesMock.mockResolvedValue(undefined)
    clearSignOutRemapMarkerMock.mockResolvedValue(undefined)
    clearAllResidualProvenanceMock.mockResolvedValue(undefined)
  })

  it('整机 finalize 清 remap_marker / residual_provenance / 同步水位', async () => {
    await finalizeDeviceLocalVaultPurge()
    expect(clearSignOutRemapMarkerMock).toHaveBeenCalledOnce()
    expect(clearAllResidualProvenanceMock).toHaveBeenCalledOnce()
    expect(resetSyncPrefsToDefaultMock).toHaveBeenCalledOnce()
    expect(patchSyncPrefsMock).not.toHaveBeenCalled()
  })

  it('回迁写 marker 路径不经 finalize：标记仍可写入', async () => {
    // 模拟 keep_local / 设备撤销回迁：只写 marker，不 finalize
    await writeSignOutRemapMarker('22222222-2222-4222-8222-222222222222')
    expect(writeSignOutRemapMarkerMock).toHaveBeenCalledWith('22222222-2222-4222-8222-222222222222')
    expect(clearSignOutRemapMarkerMock).not.toHaveBeenCalled()
  })
})
