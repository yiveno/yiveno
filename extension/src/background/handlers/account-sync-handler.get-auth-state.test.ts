import { beforeEach, describe, expect, it, vi } from 'vitest'

const {
  clearAuthSessionMock,
  getAccountBindingMock,
  clearAccountBindingMock,
  getAuthSessionMock,
  getDeviceSessionMock,
  clearDeviceSessionMock,
  patchSyncPrefsMock,
  clearSubscriptionSnapshotMock,
  ensureMemoryCloudSyncAlarmMock,
  revalidateAuthSessionMock,
  revalidateDeviceSessionMock,
  ensureDeviceSessionReadyMock,
  clearAuthValidationTimestampMock,
  clearExtensionUninstallRevokeMock,
  openWebsiteLoginPageMock,
  isAnonymousCaptchaRetryNeededMock,
  clearAnonymousCaptchaRetryNeededMock,
  getAnonymousCaptchaStateMock,
  readWebsiteAuthUiStateMock,
  broadcastRequestExtensionConnectMock,
  beginUiBridgeConnectWaitMock,
  getUiBridgePortCountMock,
  readPassiveWebsiteConnectAttemptMock,
  writePassiveWebsiteConnectAttemptMock,
  shouldSkipPassiveConnectAttemptMock,
  buildPassiveConnectPairKeyMock,
  getTrialTokenSessionMock
} = vi.hoisted(() => ({
  clearAuthSessionMock: vi.fn(),
  getAccountBindingMock: vi.fn(),
  clearAccountBindingMock: vi.fn(),
  getAuthSessionMock: vi.fn(),
  getDeviceSessionMock: vi.fn(),
  clearDeviceSessionMock: vi.fn(),
  patchSyncPrefsMock: vi.fn(),
  clearSubscriptionSnapshotMock: vi.fn(),
  ensureMemoryCloudSyncAlarmMock: vi.fn(),
  revalidateAuthSessionMock: vi.fn(),
  revalidateDeviceSessionMock: vi.fn(),
  ensureDeviceSessionReadyMock: vi.fn(),
  clearAuthValidationTimestampMock: vi.fn(),
  clearExtensionUninstallRevokeMock: vi.fn(),
  openWebsiteLoginPageMock: vi.fn(),
  isAnonymousCaptchaRetryNeededMock: vi.fn(),
  clearAnonymousCaptchaRetryNeededMock: vi.fn(),
  getAnonymousCaptchaStateMock: vi.fn(),
  readWebsiteAuthUiStateMock: vi.fn(),
  broadcastRequestExtensionConnectMock: vi.fn(() => 1),
  beginUiBridgeConnectWaitMock: vi.fn(),
  getUiBridgePortCountMock: vi.fn(() => 1),
  readPassiveWebsiteConnectAttemptMock: vi.fn(),
  writePassiveWebsiteConnectAttemptMock: vi.fn(),
  shouldSkipPassiveConnectAttemptMock: vi.fn(() => false),
  buildPassiveConnectPairKeyMock: vi.fn(
    (anonymousUserId: string, websiteUserId: string) =>
      `${anonymousUserId.trim()}|${websiteUserId.trim() || 'probe'}`
  ),
  getTrialTokenSessionMock: vi.fn(async () => null)
}))

vi.mock('@/infrastructure/identity/auth-session-service', () => ({
  clearAuthSession: clearAuthSessionMock,
  getAuthSession: getAuthSessionMock,
  setAuthSession: vi.fn()
}))

vi.mock('@/infrastructure/identity/device-session-service', () => ({
  getDeviceSession: getDeviceSessionMock,
  clearDeviceSession: clearDeviceSessionMock,
  setDeviceSession: vi.fn()
}))

vi.mock('@/infrastructure/identity/trial-token-session-service', () => ({
  getTrialTokenSession: getTrialTokenSessionMock,
  setTrialTokenSession: vi.fn(),
  clearTrialTokenSession: vi.fn()
}))

vi.mock('@/infrastructure/auth/ensure-device-session-ready', () => ({
  ensureDeviceSessionReady: ensureDeviceSessionReadyMock
}))

vi.mock('@/infrastructure/auth/turnstile-token-provider', () => ({
  isAnonymousCaptchaRetryNeeded: isAnonymousCaptchaRetryNeededMock,
  clearAnonymousCaptchaRetryNeeded: clearAnonymousCaptchaRetryNeededMock,
  getTurnstileToken: vi.fn(),
  markAnonymousCaptchaRetryNeeded: vi.fn()
}))

vi.mock('@/infrastructure/identity/anonymous-captcha-state-service', () => ({
  getAnonymousCaptchaState: getAnonymousCaptchaStateMock,
  recordAnonymousCaptchaFailure: vi.fn(),
  clearAnonymousCaptchaState: vi.fn()
}))

vi.mock('@/infrastructure/auth/device-session-revalidate', () => ({
  revalidateDeviceSession: revalidateDeviceSessionMock
}))

vi.mock('@/infrastructure/identity/local-profile-service', () => ({
  clearAccountBinding: clearAccountBindingMock,
  getAccountBinding: getAccountBindingMock,
  getOrCreateLocalProfile: vi.fn(),
  setAccountBinding: vi.fn()
}))

vi.mock('@/infrastructure/identity/sync-prefs-service', () => ({
  getSyncPrefs: vi.fn(async () => ({ enabled: true })),
  patchSyncPrefs: patchSyncPrefsMock
}))

const {
  listAllByOwnerIdMock,
  replaceRemoteWithLocalItemsMock,
  remapAccountVaultToLocalProfileMock,
  writeSignOutRemapNoticeMock
} = vi.hoisted(() => ({
  listAllByOwnerIdMock: vi.fn(async () => [] as unknown[]),
  replaceRemoteWithLocalItemsMock: vi.fn(),
  remapAccountVaultToLocalProfileMock: vi.fn(async () => ({
    clearedCount: 0,
    remappedBookmarks: 0,
    remappedExcerpts: 0
  })),
  writeSignOutRemapNoticeMock: vi.fn(async () => undefined)
}))

vi.mock('@/infrastructure/indexeddb/memory-item-repository', () => ({
  memoryItemRepository: {
    remapOwnerId: vi.fn(),
    listAllByOwnerId: listAllByOwnerIdMock,
    replaceOwnerItems: vi.fn()
  }
}))

vi.mock('@/application/identity/clear-account-vault-on-sign-out', () => ({
  clearAccountVaultOnSignOut: vi.fn(async () => ({
    clearedCount: 0,
    remappedBookmarks: 0,
    remappedExcerpts: 0
  })),
  remapAccountVaultToLocalProfile: remapAccountVaultToLocalProfileMock
}))

vi.mock('@/infrastructure/storage/sign-out-remap-notice-storage', () => ({
  writeSignOutRemapNotice: writeSignOutRemapNoticeMock
}))

vi.mock('@/infrastructure/identity/residual-provenance-service', () => ({
  recordResidualProvenance: vi.fn(async () => undefined)
}))

vi.mock('@/infrastructure/identity/subscription-service', () => ({
  clearSubscriptionSnapshot: clearSubscriptionSnapshotMock,
  getSubscriptionSnapshot: vi.fn(),
  refreshSubscriptionSnapshot: vi.fn(async () => undefined)
}))

vi.mock('@/infrastructure/sync/memory-cloud-sync-alarm', () => ({
  ensureMemoryCloudSyncAlarm: ensureMemoryCloudSyncAlarmMock
}))

vi.mock('@/infrastructure/messaging/memory-sync-api-client', () => ({
  fetchRemoteSyncStatus: vi.fn(),
  pullRemoteMemoryItems: vi.fn(),
  replaceRemoteWithLocalItems: replaceRemoteWithLocalItemsMock
}))

vi.mock('@/infrastructure/auth/extension-oauth', () => ({
  refreshAuthSession: vi.fn()
}))

vi.mock('@/infrastructure/auth/auth-session-revalidate', () => ({
  clearAuthValidationTimestamp: clearAuthValidationTimestampMock,
  revalidateAuthSession: revalidateAuthSessionMock
}))

vi.mock('@/infrastructure/browser/website-page', () => ({
  getWebsiteBaseUrl: () => 'https://yiveno.com',
  openWebsiteLoginPage: openWebsiteLoginPageMock,
  openWebsiteLogoutFromExtension: vi.fn(async () => undefined),
  openWebsiteAccountConnectPage: vi.fn(),
  openWebsiteAccountConnectPagePassive: vi.fn()
}))

vi.mock('@/infrastructure/auth/website-auth-ui-storage', () => ({
  readWebsiteAuthUiState: readWebsiteAuthUiStateMock
}))

vi.mock('@/infrastructure/auth/website-auth-probe', () => ({
  probeWebsiteSignedIn: vi.fn()
}))

vi.mock('@/infrastructure/auth/passive-website-connect-state', () => ({
  buildPassiveConnectPairKey: buildPassiveConnectPairKeyMock,
  shouldSkipPassiveConnectAttempt: shouldSkipPassiveConnectAttemptMock,
  readPassiveWebsiteConnectAttempt: readPassiveWebsiteConnectAttemptMock,
  writePassiveWebsiteConnectAttempt: writePassiveWebsiteConnectAttemptMock
}))

vi.mock('@/background/listeners/ui-bridge', () => ({
  beginUiBridgeConnectWait: beginUiBridgeConnectWaitMock,
  broadcastRequestExtensionConnect: broadcastRequestExtensionConnectMock,
  clearUiBridgeConnectWait: vi.fn(),
  getUiBridgePortCount: getUiBridgePortCountMock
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

vi.mock('@/infrastructure/logging/logger', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() }
}))

import { handleGetAuthState } from '@/background/handlers/account-sync-handler'

const accountId = '22222222-2222-4222-8222-222222222222'

describe('handleGetAuthState · refresh 作废', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.stubGlobal('chrome', { runtime: { id: 'ext-under-test' } })
    getTrialTokenSessionMock.mockResolvedValue(null)
    getAccountBindingMock.mockResolvedValue({
      accountId,
      boundAt: '2026-08-01T00:00:00.000Z'
    })
    getDeviceSessionMock.mockResolvedValue(null)
    ensureDeviceSessionReadyMock.mockResolvedValue({ device: null, note: 'no_anonymous_passive' })
    isAnonymousCaptchaRetryNeededMock.mockResolvedValue(false)
    clearAnonymousCaptchaRetryNeededMock.mockResolvedValue(undefined)
    getAnonymousCaptchaStateMock.mockResolvedValue(null)
    getAuthSessionMock.mockResolvedValue({
      accessToken: 'at',
      refreshToken: 'rt',
      userId: accountId,
      expiresAt: Math.floor(Date.now() / 1000) + 3600
    })
    clearAuthSessionMock.mockResolvedValue(undefined)
    clearDeviceSessionMock.mockResolvedValue(undefined)
    clearAccountBindingMock.mockResolvedValue(undefined)
    patchSyncPrefsMock.mockResolvedValue({ enabled: false })
    clearSubscriptionSnapshotMock.mockResolvedValue(undefined)
    ensureMemoryCloudSyncAlarmMock.mockResolvedValue(undefined)
    clearAuthValidationTimestampMock.mockResolvedValue(undefined)
    clearExtensionUninstallRevokeMock.mockResolvedValue(false)
    openWebsiteLoginPageMock.mockResolvedValue(undefined)
    listAllByOwnerIdMock.mockResolvedValue([])
    remapAccountVaultToLocalProfileMock.mockResolvedValue({
      clearedCount: 0,
      remappedBookmarks: 0,
      remappedExcerpts: 0
    })
    writeSignOutRemapNoticeMock.mockResolvedValue(undefined)
  })

  it('revalidate invalid → 全量回迁 + flush 成功文案', async () => {
    revalidateAuthSessionMock.mockResolvedValue({
      status: 'invalid',
      reason: 'session_revoked'
    })

    const result = await handleGetAuthState()

    expect(result).toEqual({
      ok: true,
      signedIn: false,
      binding: null,
      syncPrefs: { enabled: true }
    })
    expect(remapAccountVaultToLocalProfileMock).toHaveBeenCalledWith(accountId)
    expect(writeSignOutRemapNoticeMock).toHaveBeenCalledWith(true)
    expect(clearAuthSessionMock).toHaveBeenCalled()
    expect(clearAccountBindingMock).toHaveBeenCalled()
    expect(clearExtensionUninstallRevokeMock).toHaveBeenCalledWith({
      revokeRemote: true
    })
    expect(openWebsiteLoginPageMock).not.toHaveBeenCalled()
  })

  it('revalidate invalid + flush 失败 → 回迁保留并写 flushOk=false 提示', async () => {
    revalidateAuthSessionMock.mockResolvedValue({
      status: 'invalid',
      reason: 'session_revoked'
    })
    listAllByOwnerIdMock.mockResolvedValue([
      { id: 'e1', ownerId: accountId, type: 'text_excerpt', updatedAt: '2026-01-01T00:00:00.000Z' }
    ])
    replaceRemoteWithLocalItemsMock.mockRejectedValue(new Error('network'))

    await handleGetAuthState()

    expect(remapAccountVaultToLocalProfileMock).toHaveBeenCalledWith(accountId)
    expect(writeSignOutRemapNoticeMock).toHaveBeenCalledWith(false)
    expect(clearAuthSessionMock).toHaveBeenCalled()
  })

  it('revalidate uncertain → 保留登录态，不打开 login', async () => {
    revalidateAuthSessionMock.mockResolvedValue({
      status: 'uncertain',
      reason: 'network'
    })

    const result = await handleGetAuthState()

    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.signedIn).toBe(true)
    expect(clearAuthSessionMock).not.toHaveBeenCalled()
    expect(openWebsiteLoginPageMock).not.toHaveBeenCalled()
  })

  it('device 会话 401 invalid + 正式 → 全量回迁，不走 uninstall revoke', async () => {
    const device = {
      deviceToken: 'ydt_' + 'd'.repeat(64),
      deviceId: '33333333-3333-4333-8333-333333333333',
      userId: accountId,
      isAnonymous: false,
      createdAt: '2026-11-20T08:00:00.000Z'
    }
    getDeviceSessionMock.mockResolvedValue(device)
    ensureDeviceSessionReadyMock.mockResolvedValue({ device, note: 'already_device' })
    revalidateDeviceSessionMock.mockResolvedValue({
      status: 'invalid',
      reason: 'device_token_unauthorized'
    })

    const result = await handleGetAuthState()

    expect(result).toEqual({
      ok: true,
      signedIn: false,
      binding: null,
      syncPrefs: { enabled: true }
    })
    expect(remapAccountVaultToLocalProfileMock).toHaveBeenCalledWith(accountId)
    expect(writeSignOutRemapNoticeMock).toHaveBeenCalledWith(true)
    expect(clearDeviceSessionMock).toHaveBeenCalled()
    expect(clearAccountBindingMock).toHaveBeenCalled()
    expect(clearExtensionUninstallRevokeMock).not.toHaveBeenCalled()
    expect(revalidateAuthSessionMock).not.toHaveBeenCalled()
  })

  it('device 会话 401 invalid + 匿名 → 仅清会话/binding，不回迁', async () => {
    const device = {
      deviceToken: 'ydt_' + 'a'.repeat(64),
      deviceId: '33333333-3333-4333-8333-333333333333',
      userId: accountId,
      isAnonymous: true,
      createdAt: '2026-11-20T08:00:00.000Z'
    }
    getDeviceSessionMock.mockResolvedValue(device)
    ensureDeviceSessionReadyMock.mockResolvedValue({ device, note: 'already_device' })
    revalidateDeviceSessionMock.mockResolvedValue({
      status: 'invalid',
      reason: 'device_token_unauthorized'
    })

    await handleGetAuthState()

    expect(remapAccountVaultToLocalProfileMock).not.toHaveBeenCalled()
    expect(writeSignOutRemapNoticeMock).not.toHaveBeenCalled()
    expect(clearDeviceSessionMock).toHaveBeenCalled()
    expect(clearAccountBindingMock).toHaveBeenCalled()
    expect(clearExtensionUninstallRevokeMock).not.toHaveBeenCalled()
  })

  it('device 会话 uncertain → 保留登录态', async () => {
    const device = {
      deviceToken: 'ydt_' + 'u'.repeat(64),
      deviceId: '33333333-3333-4333-8333-333333333333',
      userId: accountId,
      email: 'u@example.com',
      isAnonymous: false,
      createdAt: '2026-11-20T08:00:00.000Z'
    }
    getDeviceSessionMock.mockResolvedValue(device)
    ensureDeviceSessionReadyMock.mockResolvedValue({ device, note: 'already_device' })
    revalidateDeviceSessionMock.mockResolvedValue({
      status: 'uncertain',
      reason: 'http_503'
    })

    const result = await handleGetAuthState()

    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.signedIn).toBe(true)
    expect(result.isAnonymous).toBe(false)
    expect(result.email).toBe('u@example.com')
    expect(clearDeviceSessionMock).not.toHaveBeenCalled()
  })

  it('passive ensure：不创建匿名会话；无凭证无 binding → anonymousSessionPending', async () => {
    getAccountBindingMock.mockResolvedValue(null)
    getDeviceSessionMock.mockResolvedValue(null)
    getAuthSessionMock.mockResolvedValue(null)
    ensureDeviceSessionReadyMock.mockResolvedValue({
      device: null,
      note: 'no_anonymous_passive'
    })
    isAnonymousCaptchaRetryNeededMock.mockResolvedValue(false)

    const result = await handleGetAuthState()

    expect(ensureDeviceSessionReadyMock).toHaveBeenCalledWith({ createAnonymous: false })
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.signedIn).toBe(false)
    expect(result.anonymousSessionPending).toBe(true)
    expect(result.anonymousCaptchaRetryNeeded).toBeUndefined()
    expect(result.anonymousCaptchaFailureReason).toBeUndefined()
    expect(result.anonymousCaptchaRetryAt).toBeUndefined()
  })

  it('有 binding 无凭证（孤儿）时 anonymousSessionPending 不为 true', async () => {
    getAccountBindingMock.mockResolvedValue({
      accountId,
      boundAt: '2026-08-01T00:00:00.000Z'
    })
    getDeviceSessionMock.mockResolvedValue(null)
    getAuthSessionMock.mockResolvedValue(null)
    ensureDeviceSessionReadyMock.mockResolvedValue({
      device: null,
      note: 'no_anonymous_passive'
    })
    isAnonymousCaptchaRetryNeededMock.mockResolvedValue(false)

    const result = await handleGetAuthState()

    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.signedIn).toBe(false)
    expect(result.anonymousSessionPending).toBeUndefined()
  })

  it('持久化失败态下带 anonymousCaptchaFailureReason 与 anonymousCaptchaRetryAt', async () => {
    getAccountBindingMock.mockResolvedValue(null)
    getDeviceSessionMock.mockResolvedValue(null)
    getAuthSessionMock.mockResolvedValue(null)
    ensureDeviceSessionReadyMock.mockResolvedValue({
      device: null,
      note: 'no_anonymous_passive'
    })
    isAnonymousCaptchaRetryNeededMock.mockResolvedValue(true)
    getAnonymousCaptchaStateMock.mockResolvedValue({
      lastFailedAt: '2026-11-30T00:00:00.000Z',
      count: 1,
      reason: 'timeout'
    })

    const result = await handleGetAuthState()

    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.anonymousCaptchaRetryNeeded).toBe(true)
    expect(result.anonymousCaptchaFailureReason).toBe('timeout')
    expect(result.anonymousCaptchaRetryAt).toBe('2026-12-01T00:00:00.000Z')
    expect(result.anonymousSessionPending).toBe(true)
  })

  it('失败态无 reason 时 anonymousCaptchaFailureReason 为 unreachable', async () => {
    getAccountBindingMock.mockResolvedValue(null)
    getDeviceSessionMock.mockResolvedValue(null)
    getAuthSessionMock.mockResolvedValue(null)
    ensureDeviceSessionReadyMock.mockResolvedValue({
      device: null,
      note: 'no_anonymous_passive'
    })
    isAnonymousCaptchaRetryNeededMock.mockResolvedValue(true)
    getAnonymousCaptchaStateMock.mockResolvedValue({
      lastFailedAt: '2026-11-30T12:00:00.000Z',
      count: 2
    })

    const result = await handleGetAuthState()

    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.anonymousCaptchaRetryNeeded).toBe(true)
    expect(result.anonymousCaptchaFailureReason).toBe('unreachable')
    expect(result.anonymousCaptchaRetryAt).toBe('2026-12-01T12:00:00.000Z')
  })

  it('匿名 device revalidate valid + UI 态 signedIn → 返回后触发被动接通广播', async () => {
    const device = {
      deviceToken: 'ydt_' + 'a'.repeat(64),
      deviceId: '33333333-3333-4333-8333-333333333333',
      userId: accountId,
      isAnonymous: true,
      createdAt: '2026-11-20T08:00:00.000Z'
    }
    getDeviceSessionMock.mockResolvedValue(device)
    ensureDeviceSessionReadyMock.mockResolvedValue({ device, note: 'already_device' })
    revalidateDeviceSessionMock.mockResolvedValue({
      status: 'valid',
      reason: 'device_token_ok'
    })
    readWebsiteAuthUiStateMock.mockResolvedValue({
      signedIn: true,
      userId: '44444444-4444-4444-8444-444444444444',
      at: Date.now()
    })
    readPassiveWebsiteConnectAttemptMock.mockResolvedValue(null)
    shouldSkipPassiveConnectAttemptMock.mockReturnValue(false)
    getAuthSessionMock.mockResolvedValue(null)
    beginUiBridgeConnectWaitMock.mockImplementation(
      (handlers: { onResult: (status: string) => void }) => {
        queueMicrotask(() => handlers.onResult('ok'))
      }
    )
    vi.stubGlobal('chrome', {
      runtime: { id: 'ext-under-test' },
      storage: {
        onChanged: {
          addListener: vi.fn(),
          removeListener: vi.fn()
        }
      }
    })

    const result = await handleGetAuthState()
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.signedIn).toBe(true)
    expect(result.isAnonymous).toBe(true)

    await vi.waitFor(() => {
      expect(broadcastRequestExtensionConnectMock).toHaveBeenCalledWith('ext-under-test')
    })
  })

  it('真实 device revalidate valid → 不触发被动接通广播', async () => {
    const device = {
      deviceToken: 'ydt_' + 'r'.repeat(64),
      deviceId: '33333333-3333-4333-8333-333333333333',
      userId: accountId,
      isAnonymous: false,
      createdAt: '2026-11-20T08:00:00.000Z'
    }
    getDeviceSessionMock.mockResolvedValue(device)
    ensureDeviceSessionReadyMock.mockResolvedValue({ device, note: 'already_device' })
    revalidateDeviceSessionMock.mockResolvedValue({
      status: 'valid',
      reason: 'device_token_ok'
    })
    readWebsiteAuthUiStateMock.mockResolvedValue({
      signedIn: true,
      userId: '44444444-4444-4444-8444-444444444444',
      at: Date.now()
    })

    const result = await handleGetAuthState()
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.signedIn).toBe(true)
    expect(result.isAnonymous).toBe(false)

    await new Promise(resolve => setTimeout(resolve, 20))
    expect(broadcastRequestExtensionConnectMock).not.toHaveBeenCalled()
  })
})
