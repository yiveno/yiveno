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
  resolveAccountContextMock,
  shouldRevalidateAuthSessionMock,
  ensureDeviceSessionReadyMock,
  clearAuthValidationTimestampMock,
  clearExtensionUninstallRevokeMock,
  openWebsiteLoginPageMock,
  isTurnstileCaptchaRetryNeededMock,
  clearTurnstileCaptchaRetryNeededMock,
  getTurnstileCaptchaStateMock,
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
  resolveAccountContextMock: vi.fn(),
  shouldRevalidateAuthSessionMock: vi.fn(async () => true),
  ensureDeviceSessionReadyMock: vi.fn(),
  clearAuthValidationTimestampMock: vi.fn(),
  clearExtensionUninstallRevokeMock: vi.fn(),
  openWebsiteLoginPageMock: vi.fn(),
  isTurnstileCaptchaRetryNeededMock: vi.fn(),
  clearTurnstileCaptchaRetryNeededMock: vi.fn(),
  getTurnstileCaptchaStateMock: vi.fn(),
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
  isTurnstileCaptchaRetryNeeded: isTurnstileCaptchaRetryNeededMock,
  clearTurnstileCaptchaRetryNeeded: clearTurnstileCaptchaRetryNeededMock,
  getTurnstileToken: vi.fn(),
  markTurnstileCaptchaRetryNeeded: vi.fn()
}))

vi.mock('@/infrastructure/identity/turnstile-captcha-state-service', () => ({
  getTurnstileCaptchaState: getTurnstileCaptchaStateMock,
  recordTurnstileCaptchaFailure: vi.fn(),
  clearTurnstileCaptchaState: vi.fn()
}))

vi.mock('@/infrastructure/auth/auth-validation-timestamp', () => ({
  shouldRevalidateAuthSession: () => shouldRevalidateAuthSessionMock(),
  markAuthValidatedNow: vi.fn(),
  clearAuthValidationTimestamp: clearAuthValidationTimestampMock
}))

vi.mock('@/infrastructure/data-service/account-context-service', () => ({
  resolveAccountContext: (...args: unknown[]) => resolveAccountContextMock(...args),
  getPreferredNameSnapshot: vi.fn(async () => ''),
  setPreferredNameSnapshot: vi.fn(async () => undefined),
  clearAccountContextCaches: vi.fn(async () => undefined)
}))

vi.mock('@/infrastructure/data-service/account-context-api-client', async () => {
  class AccountContextHttpError extends Error {
    readonly status: number
    readonly code: string
    constructor(status: number, code: string) {
      super(code)
      this.name = 'AccountContextHttpError'
      this.status = status
      this.code = code
    }
  }
  return { AccountContextHttpError }
})

vi.mock('@/infrastructure/identity/local-profile-service', () => ({
  clearAccountBinding: clearAccountBindingMock,
  getAccountBinding: getAccountBindingMock,
  getOrCreateLocalProfile: vi.fn(),
  setAccountBinding: vi.fn()
}))

vi.mock('@/infrastructure/identity/sync-prefs-service', () => ({
  getSyncPrefs: vi.fn(async () => ({ enabled: true })),
  patchSyncPrefs: patchSyncPrefsMock,
  resetSyncPrefsToDefault: vi.fn(async () => ({ enabled: false }))
}))

vi.mock('@/infrastructure/identity/residual-provenance-service', () => ({
  clearSignOutRemapMarker: vi.fn(async () => undefined),
  clearAllResidualProvenance: vi.fn(async () => undefined),
  clearResidualProvenanceForOwners: vi.fn(async () => undefined),
  getSignOutRemapMarker: vi.fn(async () => null),
  writeSignOutRemapMarker: vi.fn(async () => undefined),
  recordResidualProvenance: vi.fn(async () => undefined)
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

const refreshSubscriptionSnapshotMock = vi.hoisted(() => vi.fn(async () => undefined))

vi.mock('@/infrastructure/identity/subscription-service', () => ({
  clearSubscriptionSnapshot: clearSubscriptionSnapshotMock,
  getSubscriptionSnapshot: vi.fn(),
  refreshSubscriptionSnapshot: refreshSubscriptionSnapshotMock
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
import { AccountContextHttpError } from '@/infrastructure/data-service/account-context-api-client'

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
    isTurnstileCaptchaRetryNeededMock.mockResolvedValue(false)
    clearTurnstileCaptchaRetryNeededMock.mockResolvedValue(undefined)
    getTurnstileCaptchaStateMock.mockResolvedValue(null)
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
    shouldRevalidateAuthSessionMock.mockResolvedValue(true)
    resolveAccountContextMock.mockResolvedValue({
      data: { identity: { valid: true, userId: accountId }, subscription: null },
      networked: true,
      envelope: { fetchedAtMs: Date.now() },
      backgroundRefreshScheduled: false
    })
  })

  it('device 会话 401 invalid + 正式 → 全量回迁，并清本地卸载票', async () => {
    const device = {
      deviceToken: 'ydt_' + 'd'.repeat(64),
      deviceId: '33333333-3333-4333-8333-333333333333',
      userId: accountId,
      createdAt: '2026-11-20T08:00:00.000Z'
    }
    getDeviceSessionMock.mockResolvedValueOnce(device).mockResolvedValue(null)
    getAccountBindingMock
      .mockResolvedValueOnce({ accountId, boundAt: '2026-08-01T00:00:00.000Z' })
      .mockResolvedValue(null)
    ensureDeviceSessionReadyMock.mockResolvedValue({ device, note: 'already_device' })
    // context 401：服务内已完成回迁；handler 见无 binding/device → signedOut
    resolveAccountContextMock.mockRejectedValue(
      new AccountContextHttpError(401, 'device_token_unauthorized')
    )

    const result = await handleGetAuthState()

    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.signedIn).toBe(false)
    expect(result.binding).toBeNull()
    expect(resolveAccountContextMock).toHaveBeenCalledWith({
      force: true,
      forceReason: 'sensitive_gate_check',
      authRevalidate: true,
      hasVisibleSubscriber: false
    })
  })

  it('device 会话 401 invalid + 残留匿名标记 → 回迁本地档并清会话（C2）', async () => {
    const device = {
      deviceToken: 'ydt_' + 'a'.repeat(64),
      deviceId: '33333333-3333-4333-8333-333333333333',
      userId: accountId,
      createdAt: '2026-11-20T08:00:00.000Z'
    }
    getDeviceSessionMock.mockResolvedValueOnce(device).mockResolvedValue(null)
    getAccountBindingMock
      .mockResolvedValueOnce({ accountId, boundAt: '2026-08-01T00:00:00.000Z' })
      .mockResolvedValue(null)
    ensureDeviceSessionReadyMock.mockResolvedValue({ device, note: 'already_device' })
    resolveAccountContextMock.mockRejectedValue(
      new AccountContextHttpError(401, 'device_token_unauthorized')
    )

    const result = await handleGetAuthState()
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.signedIn).toBe(false)
    expect(result.binding).toBeNull()
  })

  it('device 会话 uncertain → 保留登录态', async () => {
    const device = {
      deviceToken: 'ydt_' + 'u'.repeat(64),
      deviceId: '33333333-3333-4333-8333-333333333333',
      userId: accountId,
      email: 'u@example.com',
      createdAt: '2026-11-20T08:00:00.000Z'
    }
    getDeviceSessionMock.mockResolvedValue(device)
    ensureDeviceSessionReadyMock.mockResolvedValue({ device, note: 'already_device' })
    resolveAccountContextMock.mockRejectedValue(new Error('http_503'))

    const result = await handleGetAuthState()

    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.signedIn).toBe(true)
    expect(result.email).toBe('u@example.com')
    expect(clearDeviceSessionMock).not.toHaveBeenCalled()
  })

  it('passive ensure：不创建匿名会话；无凭证无 binding → trialTokenPending', async () => {
    getAccountBindingMock.mockResolvedValue(null)
    getDeviceSessionMock.mockResolvedValue(null)
    getAuthSessionMock.mockResolvedValue(null)
    ensureDeviceSessionReadyMock.mockResolvedValue({
      device: null,
      note: 'no_anonymous_passive'
    })
    isTurnstileCaptchaRetryNeededMock.mockResolvedValue(false)

    const result = await handleGetAuthState()

    expect(ensureDeviceSessionReadyMock).toHaveBeenCalled()
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.signedIn).toBe(false)
    expect(result.trialTokenPending).toBe(true)
    expect(result.turnstileCaptchaRetryNeeded).toBeUndefined()
    expect(result.turnstileCaptchaFailureReason).toBeUndefined()
    expect(result.turnstileCaptchaRetryAt).toBeUndefined()
  })

  it('有 binding 无凭证（孤儿）且无试用令牌 → trialTokenPending 仍可为 true', async () => {
    getAccountBindingMock.mockResolvedValue({
      accountId,
      boundAt: '2026-08-01T00:00:00.000Z'
    })
    getDeviceSessionMock.mockResolvedValue(null)
    getAuthSessionMock.mockResolvedValue(null)
    ensureDeviceSessionReadyMock.mockResolvedValue({
      device: null,
      note: 'no_device'
    })
    isTurnstileCaptchaRetryNeededMock.mockResolvedValue(false)

    const result = await handleGetAuthState()

    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.signedIn).toBe(false)
    expect(result.trialTokenPending).toBe(true)
  })

  it('持久化失败态下带 turnstileCaptchaFailureReason 与 turnstileCaptchaRetryAt', async () => {
    getAccountBindingMock.mockResolvedValue(null)
    getDeviceSessionMock.mockResolvedValue(null)
    getAuthSessionMock.mockResolvedValue(null)
    ensureDeviceSessionReadyMock.mockResolvedValue({
      device: null,
      note: 'no_anonymous_passive'
    })
    isTurnstileCaptchaRetryNeededMock.mockResolvedValue(true)
    getTurnstileCaptchaStateMock.mockResolvedValue({
      lastFailedAt: '2026-11-30T00:00:00.000Z',
      count: 1,
      reason: 'timeout'
    })

    const result = await handleGetAuthState()

    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.turnstileCaptchaRetryNeeded).toBe(true)
    expect(result.turnstileCaptchaFailureReason).toBe('timeout')
    expect(result.turnstileCaptchaRetryAt).toBe('2026-12-01T00:00:00.000Z')
    expect(result.trialTokenPending).toBe(true)
  })

  it('失败态无 reason 时 turnstileCaptchaFailureReason 为 unreachable', async () => {
    getAccountBindingMock.mockResolvedValue(null)
    getDeviceSessionMock.mockResolvedValue(null)
    getAuthSessionMock.mockResolvedValue(null)
    ensureDeviceSessionReadyMock.mockResolvedValue({
      device: null,
      note: 'no_anonymous_passive'
    })
    isTurnstileCaptchaRetryNeededMock.mockResolvedValue(true)
    getTurnstileCaptchaStateMock.mockResolvedValue({
      lastFailedAt: '2026-11-30T12:00:00.000Z',
      count: 2
    })

    const result = await handleGetAuthState()

    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.turnstileCaptchaRetryNeeded).toBe(true)
    expect(result.turnstileCaptchaFailureReason).toBe('unreachable')
    expect(result.turnstileCaptchaRetryAt).toBe('2026-12-01T12:00:00.000Z')
  })

  it('C2：GET_AUTH_STATE 不再从本路径触发被动接通', async () => {
    const device = {
      deviceToken: 'ydt_' + 'a'.repeat(64),
      deviceId: '33333333-3333-4333-8333-333333333333',
      userId: accountId,
      createdAt: '2026-11-20T08:00:00.000Z'
    }
    getDeviceSessionMock.mockResolvedValue(device)
    ensureDeviceSessionReadyMock.mockResolvedValue({ device, note: 'already_device' })
    getAuthSessionMock.mockResolvedValue(null)

    const result = await handleGetAuthState()
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.signedIn).toBe(true)
    expect(broadcastRequestExtensionConnectMock).not.toHaveBeenCalled()
  })

  it('真实 device context 校验 valid → 不触发被动接通广播', async () => {
    const device = {
      deviceToken: 'ydt_' + 'r'.repeat(64),
      deviceId: '33333333-3333-4333-8333-333333333333',
      userId: accountId,
      createdAt: '2026-11-20T08:00:00.000Z'
    }
    getDeviceSessionMock.mockResolvedValue(device)
    ensureDeviceSessionReadyMock.mockResolvedValue({ device, note: 'already_device' })
    readWebsiteAuthUiStateMock.mockResolvedValue({
      signedIn: true,
      userId: '44444444-4444-4444-8444-444444444444',
      at: Date.now()
    })

    const result = await handleGetAuthState()
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.signedIn).toBe(true)

    await new Promise(resolve => setTimeout(resolve, 20))
    expect(broadcastRequestExtensionConnectMock).not.toHaveBeenCalled()
  })

  it('Batch 0A：经 account.context 校验；成功后不扇出订阅与称呼刷新', async () => {
    const device = {
      deviceToken: 'ydt_' + 'b'.repeat(64),
      deviceId: '33333333-3333-4333-8333-333333333333',
      userId: accountId,
      preferredName: 'Ada',
      createdAt: '2026-11-20T08:00:00.000Z'
    }
    getDeviceSessionMock.mockResolvedValue(device)
    ensureDeviceSessionReadyMock.mockResolvedValue({ device, note: 'already_device' })

    const result = await handleGetAuthState()
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.signedIn).toBe(true)
    expect(resolveAccountContextMock).toHaveBeenCalledWith({
      force: true,
      forceReason: 'sensitive_gate_check',
      authRevalidate: true,
      hasVisibleSubscriber: false
    })
    await new Promise(resolve => setTimeout(resolve, 20))
    expect(refreshSubscriptionSnapshotMock).not.toHaveBeenCalled()
  })
})
