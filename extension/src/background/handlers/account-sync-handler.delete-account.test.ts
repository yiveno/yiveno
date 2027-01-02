import { beforeEach, describe, expect, it, vi } from 'vitest'

const {
  getAccountBindingMock,
  clearAccountBindingMock,
  clearDeviceSessionMock,
  patchSyncPrefsMock,
  purgeOwnerLocalDataMock,
  getDeviceSessionMock,
  deleteRemoteAccountMock,
  deleteRemoteCloudMemoryMock,
  clearPrivacyPrefsMock,
  ensureMemoryCloudSyncAlarmMock,
  clearSubscriptionSnapshotMock,
  invalidateBookmarkSyncAlignmentCacheMock
} = vi.hoisted(() => ({
  getAccountBindingMock: vi.fn(),
  clearAccountBindingMock: vi.fn(),
  clearDeviceSessionMock: vi.fn(async () => undefined),
  patchSyncPrefsMock: vi.fn(),
  purgeOwnerLocalDataMock: vi.fn(),
  getDeviceSessionMock: vi.fn(),
  deleteRemoteAccountMock: vi.fn(),
  deleteRemoteCloudMemoryMock: vi.fn(),
  clearPrivacyPrefsMock: vi.fn(),
  ensureMemoryCloudSyncAlarmMock: vi.fn(),
  clearSubscriptionSnapshotMock: vi.fn(),
  invalidateBookmarkSyncAlignmentCacheMock: vi.fn()
}))

vi.mock('@/infrastructure/identity/device-session-service', () => ({
  getDeviceSession: getDeviceSessionMock,
  clearDeviceSession: clearDeviceSessionMock,
  setDeviceSession: vi.fn()
}))

vi.mock('@/infrastructure/auth/device-register-api-client', () => ({
  revokeOwnDeviceToken: vi.fn(async () => true),
  registerDeviceViaSessionExchange: vi.fn(),
  deviceSessionFromRegisterData: vi.fn()
}))

vi.mock('@/infrastructure/identity/local-profile-service', () => ({
  clearAccountBinding: clearAccountBindingMock,
  getAccountBinding: getAccountBindingMock,
  getOrCreateLocalProfile: vi.fn(),
  setAccountBinding: vi.fn()
}))

const { resetSyncPrefsToDefaultMock } = vi.hoisted(() => ({
  resetSyncPrefsToDefaultMock: vi.fn(async () => ({ enabled: false }))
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

vi.mock('@/infrastructure/identity/privacy-prefs-service', () => ({
  ackCurrentPrivacyNotice: vi.fn(),
  clearPrivacyPrefs: clearPrivacyPrefsMock,
  getPrivacyPrefs: vi.fn(async () => ({
    noticeAckedVersion: null,
    noticeAckedAt: null
  }))
}))

vi.mock('@/application/identity/purge-owner-local-data', () => ({
  purgeOwnerLocalData: purgeOwnerLocalDataMock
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

vi.mock('@/infrastructure/messaging/memory-sync-api-client', () => ({
  deleteRemoteAccount: deleteRemoteAccountMock,
  deleteRemoteCloudMemory: deleteRemoteCloudMemoryMock,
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
  clearExtensionUninstallRevoke: vi.fn(async () => true),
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

const clearAllAccountScopedCachesMock = vi.hoisted(() =>
  vi.fn(async (_reason: string) => ({
    cleared: ['subscriptionSnapshot'],
    failed: [] as string[]
  }))
)

vi.mock('@/application/auth/account-scoped-cache-registry', () => ({
  clearAllAccountScopedCaches: (reason: string) => clearAllAccountScopedCachesMock(reason)
}))

import {
  handleDeleteAccount,
  handleDeleteCloudMemory
} from '@/background/handlers/account-sync-handler'

const accountId = '22222222-2222-4222-8222-222222222222'

describe('handleDeleteCloudMemory', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    getDeviceSessionMock.mockResolvedValue({
      deviceToken: 'ydt_' + 't'.repeat(64),
      deviceId: '33333333-3333-4333-8333-333333333333',
      userId: accountId,
      createdAt: '2026-08-01T00:00:00.000Z'
    })
    deleteRemoteCloudMemoryMock.mockResolvedValue({ deletedItems: 2, deletedBackups: 1 })
    ensureMemoryCloudSyncAlarmMock.mockResolvedValue(undefined)
    resetSyncPrefsToDefaultMock.mockResolvedValue({ enabled: false })
  })

  it('成功后 resetSyncPrefsToDefault（物理清水位）', async () => {
    const result = await handleDeleteCloudMemory()
    expect(result).toEqual({ ok: true, deletedItems: 2, deletedBackups: 1 })
    expect(deleteRemoteCloudMemoryMock).toHaveBeenCalledWith('ydt_' + 't'.repeat(64))
    expect(resetSyncPrefsToDefaultMock).toHaveBeenCalledOnce()
    expect(patchSyncPrefsMock).not.toHaveBeenCalled()
    expect(ensureMemoryCloudSyncAlarmMock).toHaveBeenCalledWith(false)
  })

  it('未登录 → SYNC_NOT_AUTHENTICATED', async () => {
    getDeviceSessionMock.mockResolvedValue(null)
    const result = await handleDeleteCloudMemory()
    expect(result).toEqual({ ok: false, errorCode: 'SYNC_NOT_AUTHENTICATED' })
    expect(deleteRemoteCloudMemoryMock).not.toHaveBeenCalled()
    expect(resetSyncPrefsToDefaultMock).not.toHaveBeenCalled()
  })
})

describe('handleDeleteAccount', () => {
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
    getDeviceSessionMock.mockResolvedValue({
      deviceToken: 'ydt_' + 't'.repeat(64),
      deviceId: '33333333-3333-4333-8333-333333333333',
      userId: accountId,
      createdAt: '2026-08-01T00:00:00.000Z'
    })
    deleteRemoteAccountMock.mockResolvedValue({ deletedItems: 3, deletedBackups: 1 })
    purgeOwnerLocalDataMock.mockResolvedValue({ clearedItemCount: 2 })
    clearPrivacyPrefsMock.mockResolvedValue(undefined)
    clearAccountBindingMock.mockResolvedValue(undefined)
    patchSyncPrefsMock.mockResolvedValue({ enabled: false })
    ensureMemoryCloudSyncAlarmMock.mockResolvedValue(undefined)
    clearSubscriptionSnapshotMock.mockResolvedValue(undefined)
  })

  it('未登录 → SYNC_NOT_AUTHENTICATED', async () => {
    getAccountBindingMock.mockResolvedValue(null)
    const result = await handleDeleteAccount()
    expect(result).toEqual({ ok: false, errorCode: 'SYNC_NOT_AUTHENTICATED' })
    expect(deleteRemoteAccountMock).not.toHaveBeenCalled()
  })

  it('成功：清云端、清本机账号桶、退登、重置隐私 ack', async () => {
    const result = await handleDeleteAccount()
    expect(result).toEqual({
      ok: true,
      deletedItems: 3,
      deletedBackups: 1,
      clearedLocalCount: 2
    })
    expect(deleteRemoteAccountMock).toHaveBeenCalledWith('ydt_' + 't'.repeat(64))
    expect(purgeOwnerLocalDataMock).toHaveBeenCalledWith(accountId, {
      clearGlobalPrivacyCaches: true
    })
    expect(invalidateBookmarkSyncAlignmentCacheMock).toHaveBeenCalledOnce()
    expect(clearPrivacyPrefsMock).toHaveBeenCalled()
    expect(clearDeviceSessionMock).toHaveBeenCalled()
    expect(clearAccountBindingMock).toHaveBeenCalled()
    expect(clearAllAccountScopedCachesMock).toHaveBeenCalledWith('sign_out')
    expect(patchSyncPrefsMock).not.toHaveBeenCalled()
  })

  it('远端失败 → ACCOUNT_DELETE_FAILED，不清本机', async () => {
    deleteRemoteAccountMock.mockRejectedValue(new Error('account_delete_failed'))
    const result = await handleDeleteAccount()
    expect(result).toMatchObject({
      ok: false,
      errorCode: 'ACCOUNT_DELETE_FAILED',
      error: 'account_delete_failed'
    })
    expect(purgeOwnerLocalDataMock).not.toHaveBeenCalled()
    expect(clearDeviceSessionMock).not.toHaveBeenCalled()
  })

  it('清库半毁后仍 finishSignOutSession（退登）', async () => {
    purgeOwnerLocalDataMock.mockRejectedValue(
      new Error('purge_owner_partial_failure:page_previews')
    )
    const result = await handleDeleteAccount()
    expect(result).toMatchObject({
      ok: false,
      errorCode: 'ACCOUNT_DELETE_FAILED',
      error: 'purge_owner_partial_failure:page_previews'
    })
    expect(clearPrivacyPrefsMock).toHaveBeenCalled()
    expect(clearDeviceSessionMock).toHaveBeenCalled()
    expect(clearAccountBindingMock).toHaveBeenCalled()
    expect(clearAllAccountScopedCachesMock).toHaveBeenCalledWith('sign_out')
    expect(ensureMemoryCloudSyncAlarmMock).toHaveBeenCalledWith(false)
  })
})
