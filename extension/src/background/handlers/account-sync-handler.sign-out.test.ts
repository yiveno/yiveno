import { beforeEach, describe, expect, it, vi } from 'vitest'

const {
  clearAuthSessionMock,
  getAccountBindingMock,
  clearAccountBindingMock,
  getOrCreateLocalProfileMock,
  patchSyncPrefsMock,
  resetSyncPrefsToDefaultMock,
  remapOwnerIdMock,
  listAllByOwnerIdMock,
  replaceOwnerItemsMock,
  purgeOwnerLocalDataMock,
  purgeDeviceLocalVaultMock,
  flushAccountExcerptsToCloudMock,
  getAuthSessionMock,
  getDeviceSessionMock,
  clearDeviceSessionMock,
  setAuthSessionMock,
  setAccountBindingMock,
  revokeOwnDeviceTokenMock,
  clearSubscriptionSnapshotMock,
  ensureMemoryCloudSyncAlarmMock,
  clearAccountVaultOnSignOutMock,
  clearExtensionUninstallRevokeMock,
  invalidateBookmarkSyncAlignmentCacheMock,
  updateUserSettingsMock,
  syncListenersMock,
  resetChromeBookmarkImportAfterLocalClearMock,
  clearChromeBookmarkDeleteTombstonesMock
} = vi.hoisted(() => ({
  clearAuthSessionMock: vi.fn(),
  getAccountBindingMock: vi.fn(),
  clearAccountBindingMock: vi.fn(),
  getOrCreateLocalProfileMock: vi.fn(),
  patchSyncPrefsMock: vi.fn(),
  resetSyncPrefsToDefaultMock: vi.fn(),
  remapOwnerIdMock: vi.fn(),
  listAllByOwnerIdMock: vi.fn(),
  replaceOwnerItemsMock: vi.fn(),
  purgeOwnerLocalDataMock: vi.fn(),
  purgeDeviceLocalVaultMock: vi.fn(),
  flushAccountExcerptsToCloudMock: vi.fn(),
  getAuthSessionMock: vi.fn(),
  getDeviceSessionMock: vi.fn(),
  clearDeviceSessionMock: vi.fn(),
  setAuthSessionMock: vi.fn(),
  setAccountBindingMock: vi.fn(),
  revokeOwnDeviceTokenMock: vi.fn(),
  clearSubscriptionSnapshotMock: vi.fn(),
  ensureMemoryCloudSyncAlarmMock: vi.fn(),
  clearAccountVaultOnSignOutMock: vi.fn(),
  clearExtensionUninstallRevokeMock: vi.fn(async () => true),
  invalidateBookmarkSyncAlignmentCacheMock: vi.fn(),
  updateUserSettingsMock: vi.fn(),
  syncListenersMock: vi.fn(),
  resetChromeBookmarkImportAfterLocalClearMock: vi.fn(),
  clearChromeBookmarkDeleteTombstonesMock: vi.fn()
}))

vi.mock('@/infrastructure/identity/auth-session-service', () => ({
  clearAuthSession: clearAuthSessionMock,
  getAuthSession: getAuthSessionMock,
  setAuthSession: setAuthSessionMock
}))

vi.mock('@/infrastructure/identity/device-session-service', () => ({
  getDeviceSession: getDeviceSessionMock,
  clearDeviceSession: clearDeviceSessionMock,
  setDeviceSession: vi.fn()
}))

vi.mock('@/infrastructure/auth/device-register-api-client', () => ({
  revokeOwnDeviceToken: revokeOwnDeviceTokenMock,
  registerDeviceViaSessionExchange: vi.fn(),
  deviceSessionFromRegisterData: vi.fn()
}))

vi.mock('@/infrastructure/identity/local-profile-service', () => ({
  clearAccountBinding: clearAccountBindingMock,
  getAccountBinding: getAccountBindingMock,
  getOrCreateLocalProfile: getOrCreateLocalProfileMock,
  setAccountBinding: setAccountBindingMock
}))

vi.mock('@/infrastructure/identity/sync-prefs-service', () => ({
  getSyncPrefs: vi.fn(async () => ({ enabled: false })),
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

vi.mock('@/infrastructure/indexeddb/memory-item-repository', () => ({
  memoryItemRepository: {
    remapOwnerId: remapOwnerIdMock,
    listAllByOwnerId: listAllByOwnerIdMock,
    replaceOwnerItems: replaceOwnerItemsMock
  }
}))

vi.mock('@/application/identity/clear-account-vault-on-sign-out', () => ({
  clearAccountVaultOnSignOut: clearAccountVaultOnSignOutMock
}))

vi.mock('@/application/identity/purge-owner-local-data', () => ({
  purgeOwnerLocalData: purgeOwnerLocalDataMock
}))

vi.mock('@/application/identity/purge-device-local-vault', () => ({
  purgeDeviceLocalVault: purgeDeviceLocalVaultMock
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

vi.mock('@/infrastructure/storage/chrome-bookmark-delete-tombstone-storage', () => ({
  clearChromeBookmarkDeleteTombstones: clearChromeBookmarkDeleteTombstonesMock
}))

vi.mock('@/infrastructure/storage/memory-vault-revision-storage', () => ({
  bumpMemoryVaultRevision: vi.fn(async () => undefined)
}))

vi.mock('@/infrastructure/identity/subscription-service', () => ({
  clearSubscriptionSnapshot: clearSubscriptionSnapshotMock,
  getSubscriptionSnapshot: vi.fn(),
  refreshSubscriptionSnapshot: vi.fn()
}))

vi.mock('@/infrastructure/sync/memory-cloud-sync-alarm', () => ({
  ensureMemoryCloudSyncAlarm: ensureMemoryCloudSyncAlarmMock
}))

vi.mock('@/application/auth/flush-account-excerpts-to-cloud', () => ({
  flushAccountExcerptsToCloud: flushAccountExcerptsToCloudMock
}))

vi.mock('@/infrastructure/messaging/memory-sync-api-client', () => ({
  fetchRemoteSyncStatus: vi.fn(),
  pullRemoteMemoryItems: vi.fn(),
  pullRemoteMemoryItemsPage: vi.fn(async () => ({ items: [], nextCursor: null, hasMore: false })),
  pushRemoteMemoryItems: vi.fn(),
  replaceRemoteWithLocalItems: vi.fn()
}))

vi.mock('@/infrastructure/auth/auth-validation-timestamp', () => ({
  clearAuthValidationTimestamp: vi.fn(async () => undefined)
}))

vi.mock('@/infrastructure/auth/clear-legacy-auth-session', () => ({
  clearLegacyAuthSessionIfNeeded: vi.fn(async () => ({ cleared: false }))
}))

vi.mock('@/infrastructure/browser/website-page', () => ({
  getWebsiteBaseUrl: () => 'https://yiveno.com',
  openWebsiteLoginPage: vi.fn()
}))

vi.mock('@/infrastructure/auth/extension-uninstall-url', () => ({
  clearExtensionUninstallRevoke: clearExtensionUninstallRevokeMock,
  registerExtensionUninstallRevoke: vi.fn(async () => undefined)
}))

vi.mock('@/infrastructure/logging/flow-log', () => ({
  flowStart: () => 0,
  flowOk: vi.fn(),
  flowFail: vi.fn()
}))

vi.mock('@/application/memory/bookmark-sync-alignment-cache', () => ({
  invalidateBookmarkSyncAlignmentCache: invalidateBookmarkSyncAlignmentCacheMock
}))

vi.mock('@/infrastructure/storage/sign-out-remap-notice-storage', () => ({
  writeSignOutRemapNotice: vi.fn(async () => undefined)
}))

vi.mock('@/infrastructure/logging/logger', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() }
}))

const clearAllAccountScopedCachesMock = vi.hoisted(() =>
  vi.fn(async (_reason: string) => ({
    cleared: ['subscriptionSnapshot'],
    failed: [] as string[]
  }))
)

vi.mock('@/application/auth/account-scoped-cache-registry', () => ({
  clearAllAccountScopedCaches: (reason: string) => clearAllAccountScopedCachesMock(reason)
}))

import { handleAuthSignOut } from '@/background/handlers/account-sync-handler'

const accountId = '22222222-2222-4222-8222-222222222222'
const localProfileId = '11111111-1111-4111-8111-111111111111'

describe('handleAuthSignOut', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    clearAllAccountScopedCachesMock.mockResolvedValue({
      cleared: ['subscriptionSnapshot'],
      failed: []
    })
    getAccountBindingMock.mockResolvedValue({
      accountId,
      boundAt: '2026-08-01T00:00:00.000Z'
    })
    getOrCreateLocalProfileMock.mockResolvedValue({
      localProfileId,
      createdAt: '2026-08-01T00:00:00.000Z'
    })
    clearAuthSessionMock.mockResolvedValue(undefined)
    clearAccountBindingMock.mockResolvedValue(undefined)
    patchSyncPrefsMock.mockResolvedValue({ enabled: false })
    resetSyncPrefsToDefaultMock.mockResolvedValue({ enabled: false })
    remapOwnerIdMock.mockResolvedValue(0)
    clearAccountVaultOnSignOutMock.mockResolvedValue({
      clearedCount: 0,
      remappedBookmarks: 3,
      remappedExcerpts: 2
    })
    listAllByOwnerIdMock.mockResolvedValue([])
    replaceOwnerItemsMock.mockResolvedValue(0)
    getDeviceSessionMock.mockResolvedValue({
      deviceToken: 'ydt_' + 't'.repeat(64),
      deviceId: '33333333-3333-4333-8333-333333333333',
      userId: accountId,
      createdAt: '2026-08-01T00:00:00.000Z'
    })
    getAuthSessionMock.mockResolvedValue(null)
    clearDeviceSessionMock.mockResolvedValue(undefined)
    revokeOwnDeviceTokenMock.mockResolvedValue(true)
    clearSubscriptionSnapshotMock.mockResolvedValue(undefined)
    ensureMemoryCloudSyncAlarmMock.mockResolvedValue(undefined)
  })

  it('keep_local 默认全量回迁后退出', async () => {
    const result = await handleAuthSignOut('keep_local')
    expect(result).toEqual({
      ok: true,
      mode: 'keep_local',
      clearedCount: 0,
      syncedCount: 0,
      releasedToLocalCount: 5
    })
    expect(clearAccountVaultOnSignOutMock).toHaveBeenCalledWith(accountId, {
      deleteLocalExcerpts: false
    })
    expect(clearExtensionUninstallRevokeMock).toHaveBeenCalledWith({
      revokeRemote: false
    })
    expect(clearDeviceSessionMock).toHaveBeenCalled()
    expect(clearAccountBindingMock).toHaveBeenCalled()
    // F-02：退出经账号级缓存注册表清 syncPrefs 等（物理移除水位）
    expect(clearAllAccountScopedCachesMock).toHaveBeenCalledWith('sign_out')
    expect(patchSyncPrefsMock).not.toHaveBeenCalled()
  })

  it('keep_local + deleteLocalExcerpts 走旧口径 A', async () => {
    clearAccountVaultOnSignOutMock.mockResolvedValue({
      clearedCount: 2,
      remappedBookmarks: 3,
      remappedExcerpts: 0
    })
    const result = await handleAuthSignOut('keep_local', { deleteLocalExcerpts: true })
    expect(result).toEqual({
      ok: true,
      mode: 'keep_local',
      clearedCount: 2,
      syncedCount: 0,
      releasedToLocalCount: 3
    })
    expect(clearAccountVaultOnSignOutMock).toHaveBeenCalledWith(accountId, {
      deleteLocalExcerpts: true
    })
  })

  it('flush_then_keep 先上云再全量回迁', async () => {
    flushAccountExcerptsToCloudMock.mockResolvedValue(1)
    const result = await handleAuthSignOut('flush_then_keep')
    expect(result).toMatchObject({
      ok: true,
      mode: 'flush_then_keep',
      syncedCount: 1,
      releasedToLocalCount: 5,
      clearedCount: 0
    })
    expect(flushAccountExcerptsToCloudMock).toHaveBeenCalledWith(accountId)
    expect(clearAccountVaultOnSignOutMock).toHaveBeenCalledWith(accountId, {
      deleteLocalExcerpts: false
    })
  })

  it('flush_then_keep 云端失败时不退出并标记 flushFailed', async () => {
    flushAccountExcerptsToCloudMock.mockRejectedValue(new Error('network'))
    const result = await handleAuthSignOut('flush_then_keep')
    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(result.errorCode).toBe('SYNC_REPLACE_LOCAL_FAILED')
      expect(result.flushFailed).toBe(true)
    }
    expect(clearDeviceSessionMock).not.toHaveBeenCalled()
    expect(clearAccountVaultOnSignOutMock).not.toHaveBeenCalled()
  })

  it('clear_local 整机清空后退出；不 remap、不调云端删除', async () => {
    purgeDeviceLocalVaultMock.mockResolvedValue({
      clearedItemCount: 2,
      purgedOwnerIds: [accountId, localProfileId]
    })
    updateUserSettingsMock.mockResolvedValue({})
    syncListenersMock.mockResolvedValue(undefined)
    resetChromeBookmarkImportAfterLocalClearMock.mockResolvedValue(undefined)
    clearChromeBookmarkDeleteTombstonesMock.mockResolvedValue(undefined)

    const result = await handleAuthSignOut('clear_local')
    expect(result).toMatchObject({
      ok: true,
      mode: 'clear_local',
      clearedCount: 2,
      syncedCount: 0,
      releasedToLocalCount: 0
    })
    expect(purgeDeviceLocalVaultMock).toHaveBeenCalledOnce()
    expect(invalidateBookmarkSyncAlignmentCacheMock).toHaveBeenCalledOnce()
    expect(clearAccountVaultOnSignOutMock).not.toHaveBeenCalled()
    expect(clearDeviceSessionMock).toHaveBeenCalled()
    expect(clearAccountBindingMock).toHaveBeenCalled()
  })

  it('device 会话退出调 revoke-self，不走 uninstall revoke', async () => {
    const deviceToken = 'ydt_' + 'r'.repeat(64)
    getDeviceSessionMock.mockResolvedValue({
      deviceToken,
      deviceId: '33333333-3333-4333-8333-333333333333',
      userId: accountId,
      createdAt: '2026-11-20T08:00:00.000Z'
    })
    getAuthSessionMock.mockResolvedValue(null)

    const result = await handleAuthSignOut('keep_local')
    expect(result.ok).toBe(true)
    expect(revokeOwnDeviceTokenMock).toHaveBeenCalledWith(deviceToken)
    expect(clearExtensionUninstallRevokeMock).toHaveBeenCalledWith({ revokeRemote: false })
    expect(clearDeviceSessionMock).toHaveBeenCalled()
  })

  it('device revoke 失败仍退出成功', async () => {
    getDeviceSessionMock.mockResolvedValue({
      deviceToken: 'ydt_' + 'f'.repeat(64),
      deviceId: '33333333-3333-4333-8333-333333333333',
      userId: accountId,
      createdAt: '2026-11-20T08:00:00.000Z'
    })
    getAuthSessionMock.mockResolvedValue(null)
    revokeOwnDeviceTokenMock.mockResolvedValue(false)

    const result = await handleAuthSignOut('keep_local')
    expect(result.ok).toBe(true)
    expect(clearDeviceSessionMock).toHaveBeenCalled()
    expect(clearAccountBindingMock).toHaveBeenCalled()
  })

  it('P0-17：!binding + clear_local 仍清本机桶', async () => {
    getAccountBindingMock.mockResolvedValue(null)
    purgeDeviceLocalVaultMock.mockResolvedValue({
      clearedItemCount: 4,
      purgedOwnerIds: [localProfileId]
    })
    updateUserSettingsMock.mockResolvedValue({})
    syncListenersMock.mockResolvedValue(undefined)
    resetChromeBookmarkImportAfterLocalClearMock.mockResolvedValue(undefined)
    clearChromeBookmarkDeleteTombstonesMock.mockResolvedValue(undefined)

    const result = await handleAuthSignOut('clear_local')
    expect(result).toMatchObject({
      ok: true,
      mode: 'clear_local',
      clearedCount: 4
    })
    expect(purgeDeviceLocalVaultMock).toHaveBeenCalledOnce()
    expect(clearDeviceSessionMock).toHaveBeenCalled()
    expect(clearAllAccountScopedCachesMock).toHaveBeenCalledWith('sign_out')
  })

  it('P0-17：clearAllAccountScopedCaches failed 非空 → 退出报失败', async () => {
    clearAllAccountScopedCachesMock.mockResolvedValue({
      cleared: ['subscriptionSnapshot'],
      failed: ['embedQuotaBreaker']
    })
    const result = await handleAuthSignOut('keep_local')
    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(result.errorCode).toBe('AUTH_SIGN_OUT_FAILED')
      expect(result.error).toContain('account_scoped_cache_clear_failed')
    }
    // 仍须清会话（finish 在抛错前已清 device/binding）
    expect(clearDeviceSessionMock).toHaveBeenCalled()
    expect(clearAccountBindingMock).toHaveBeenCalled()
  })
})
