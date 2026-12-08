import { beforeEach, describe, expect, it, vi } from 'vitest'

const {
  getDeviceSessionMock,
  getAuthSessionMock,
  beginUiBridgeConnectWaitMock,
  broadcastRequestExtensionConnectMock,
  clearUiBridgeConnectWaitMock,
  getUiBridgePortCountMock,
  openWebsiteAccountConnectPageMock,
  openWebsiteAccountConnectPagePassiveMock,
  readWebsiteAuthUiStateMock,
  probeWebsiteSignedInMock,
  readPassiveWebsiteConnectAttemptMock,
  writePassiveWebsiteConnectAttemptMock,
  buildPassiveConnectPairKeyMock,
  shouldSkipPassiveConnectAttemptMock,
  tabsRemoveMock
} = vi.hoisted(() => ({
  getDeviceSessionMock: vi.fn(),
  getAuthSessionMock: vi.fn(),
  beginUiBridgeConnectWaitMock: vi.fn(),
  broadcastRequestExtensionConnectMock: vi.fn(() => 1),
  clearUiBridgeConnectWaitMock: vi.fn(),
  getUiBridgePortCountMock: vi.fn(() => 1),
  openWebsiteAccountConnectPageMock: vi.fn(),
  openWebsiteAccountConnectPagePassiveMock: vi.fn(),
  readWebsiteAuthUiStateMock: vi.fn(),
  probeWebsiteSignedInMock: vi.fn(),
  readPassiveWebsiteConnectAttemptMock: vi.fn(),
  writePassiveWebsiteConnectAttemptMock: vi.fn(),
  buildPassiveConnectPairKeyMock: vi.fn(
    (anonymousUserId: string, websiteUserId: string) =>
      `${anonymousUserId.trim()}|${websiteUserId.trim() || 'probe'}`
  ),
  shouldSkipPassiveConnectAttemptMock: vi.fn(() => false),
  tabsRemoveMock: vi.fn()
}))

vi.mock('@/infrastructure/identity/device-session-service', () => ({
  getDeviceSession: getDeviceSessionMock,
  clearDeviceSession: vi.fn(),
  setDeviceSession: vi.fn()
}))

vi.mock('@/infrastructure/identity/auth-session-service', () => ({
  getAuthSession: getAuthSessionMock,
  clearAuthSession: vi.fn(),
  setAuthSession: vi.fn()
}))

vi.mock('@/background/listeners/ui-bridge', () => ({
  beginUiBridgeConnectWait: beginUiBridgeConnectWaitMock,
  broadcastRequestExtensionConnect: broadcastRequestExtensionConnectMock,
  clearUiBridgeConnectWait: clearUiBridgeConnectWaitMock,
  getUiBridgePortCount: getUiBridgePortCountMock
}))

vi.mock('@/infrastructure/browser/website-page', () => ({
  getWebsiteBaseUrl: () => 'https://yiveno.com',
  openWebsiteAccountConnectPage: openWebsiteAccountConnectPageMock,
  openWebsiteAccountConnectPagePassive: openWebsiteAccountConnectPagePassiveMock,
  openWebsiteLoginPage: vi.fn()
}))

vi.mock('@/infrastructure/auth/website-auth-ui-storage', () => ({
  readWebsiteAuthUiState: readWebsiteAuthUiStateMock
}))

vi.mock('@/infrastructure/auth/website-auth-probe', () => ({
  probeWebsiteSignedIn: probeWebsiteSignedInMock
}))

vi.mock('@/infrastructure/auth/passive-website-connect-state', () => ({
  buildPassiveConnectPairKey: buildPassiveConnectPairKeyMock,
  shouldSkipPassiveConnectAttempt: shouldSkipPassiveConnectAttemptMock,
  readPassiveWebsiteConnectAttempt: readPassiveWebsiteConnectAttemptMock,
  writePassiveWebsiteConnectAttempt: writePassiveWebsiteConnectAttemptMock,
  PASSIVE_WEBSITE_CONNECT_ATTEMPT_KEY: 'yiveno:passive_website_connect_attempt',
  PASSIVE_CONNECT_STARTED_TTL_MS: 60_000,
  PASSIVE_CONNECT_FAILURE_COOLDOWN_MS: 300_000
}))

vi.mock('@/infrastructure/storage/chrome-storage-session', () => ({
  readChromeStorageSession: vi.fn().mockResolvedValue(null),
  writeChromeStorageSession: vi.fn().mockResolvedValue(undefined),
  removeChromeStorageSession: vi.fn().mockResolvedValue(undefined)
}))

vi.mock('@/infrastructure/logging/flow-log', () => ({
  flowStart: () => 0,
  flowOk: vi.fn(),
  flowFail: vi.fn()
}))

vi.mock('@/infrastructure/logging/logger', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() }
}))

vi.mock('@/infrastructure/identity/local-profile-service', () => ({
  getAccountBinding: vi.fn(),
  clearAccountBinding: vi.fn(),
  getOrCreateLocalProfile: vi.fn(),
  setAccountBinding: vi.fn()
}))
vi.mock('@/infrastructure/identity/sync-prefs-service', () => ({
  getSyncPrefs: vi.fn(async () => ({ enabled: false })),
  patchSyncPrefs: vi.fn()
}))
vi.mock('@/infrastructure/identity/subscription-service', () => ({
  clearSubscriptionSnapshot: vi.fn(),
  refreshSubscriptionSnapshot: vi.fn(),
  isProActiveFromSnapshot: vi.fn(() => false)
}))
vi.mock('@/infrastructure/auth/auth-session-revalidate', () => ({
  clearAuthValidationTimestamp: vi.fn(),
  revalidateAuthSession: vi.fn()
}))
vi.mock('@/infrastructure/auth/device-session-revalidate', () => ({
  revalidateDeviceSession: vi.fn()
}))
vi.mock('@/infrastructure/auth/ensure-device-session-ready', () => ({
  ensureDeviceSessionReady: vi.fn()
}))
vi.mock('@/infrastructure/auth/ensure-anonymous-device-session', () => ({
  ensureAnonymousDeviceSession: vi.fn()
}))
vi.mock('@/infrastructure/auth/turnstile-token-provider', () => ({
  clearAnonymousCaptchaRetryNeeded: vi.fn(async () => undefined),
  getTurnstileToken: vi.fn(),
  isAnonymousCaptchaRetryNeeded: vi.fn(async () => false),
  markAnonymousCaptchaRetryNeeded: vi.fn(async () => undefined)
}))
vi.mock('@/infrastructure/auth/extension-uninstall-url', () => ({
  clearExtensionUninstallRevoke: vi.fn()
}))
vi.mock('@/infrastructure/auth/apply-incoming-device-session', () => ({
  applyIncomingDeviceSession: vi.fn()
}))
vi.mock('@/infrastructure/auth/bind-otp-api-client', () => ({
  claimByOtpApi: vi.fn(),
  requestBindCodeApi: vi.fn(),
  verifyBindCodeApi: vi.fn()
}))
vi.mock('@/infrastructure/auth/device-register-api-client', () => ({
  deviceSessionFromRegisterData: vi.fn(),
  revokeOwnDeviceToken: vi.fn()
}))
vi.mock('@/infrastructure/auth/promote-anonymous-api-client', () => ({
  promoteAnonymousViaApi: vi.fn()
}))
vi.mock('@/infrastructure/identity/anon-exchange-401-backoff-service', () => ({
  clearAnonExchange401Backoff: vi.fn()
}))
vi.mock('@/infrastructure/identity/privacy-prefs-service', () => ({
  getPrivacyPrefs: vi.fn()
}))
vi.mock('@/infrastructure/indexeddb/memory-item-repository', () => ({
  memoryItemRepository: {}
}))
vi.mock('@/infrastructure/messaging/memory-sync-api-client', () => ({
  fetchRemoteSyncStatus: vi.fn(),
  pullRemoteMemoryItems: vi.fn(),
  pushRemoteMemoryItems: vi.fn(),
  replaceRemoteWithLocalItems: vi.fn()
}))
vi.mock('@/application/identity/orphan-owner-buckets', () => ({
  summarizeOrphanOwnerBuckets: vi.fn()
}))
vi.mock('@/application/identity/clear-account-vault-on-sign-out', () => ({
  clearAccountVaultOnSignOut: vi.fn(),
  remapAccountVaultToLocalProfile: vi.fn()
}))
vi.mock('@/application/memory/bookmark-sync-alignment-cache', () => ({
  invalidateBookmarkSyncAlignmentCache: vi.fn()
}))
vi.mock('@/infrastructure/storage/sign-out-remap-notice-storage', () => ({
  writeSignOutRemapNotice: vi.fn()
}))
vi.mock('@/infrastructure/auth/extension-oauth', () => ({
  refreshAuthProfileFields: vi.fn()
}))
vi.mock('@/infrastructure/mcp/mcp-api-client', () => ({
  putMcpReadOnlyRemote: vi.fn()
}))
vi.mock('@/infrastructure/browser/browser-online', () => ({
  readBrowserOnline: () => true
}))

import { handleAuthConnectWebsite, maybePassiveConnectWebsiteAccount } from './account-sync-handler'
import { DEVICE_SESSION_STORAGE_KEY } from '@/core/identity/device-session'

const anonDevice = {
  userId: 'anon-user',
  deviceToken: 'ydt_' + 'a'.repeat(64),
  deviceId: 'dev-anon',
  isAnonymous: true,
  createdAt: new Date().toISOString()
}

describe('maybePassiveConnectWebsiteAccount', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.stubGlobal('chrome', {
      runtime: { id: 'ext-test-id' },
      tabs: { remove: tabsRemoveMock },
      storage: {
        onChanged: {
          addListener: vi.fn(),
          removeListener: vi.fn()
        }
      }
    })
    getUiBridgePortCountMock.mockReturnValue(1)
    broadcastRequestExtensionConnectMock.mockReturnValue(1)
    getDeviceSessionMock.mockResolvedValue(anonDevice)
    getAuthSessionMock.mockResolvedValue(null)
    readPassiveWebsiteConnectAttemptMock.mockResolvedValue(null)
    writePassiveWebsiteConnectAttemptMock.mockResolvedValue(undefined)
    shouldSkipPassiveConnectAttemptMock.mockReturnValue(false)
    openWebsiteAccountConnectPagePassiveMock.mockResolvedValue(99)
    tabsRemoveMock.mockResolvedValue(undefined)
  })

  it('匿名 device + UI 态 signedIn 带 userId + Port：广播一次，终态 started→ok', async () => {
    readWebsiteAuthUiStateMock.mockResolvedValue({
      signedIn: true,
      userId: '22222222-2222-4222-8222-222222222222',
      at: Date.now()
    })
    beginUiBridgeConnectWaitMock.mockImplementation(
      (handlers: { onResult: (status: string) => void }) => {
        queueMicrotask(() => handlers.onResult('ok'))
      }
    )

    await maybePassiveConnectWebsiteAccount()

    expect(broadcastRequestExtensionConnectMock).toHaveBeenCalledTimes(1)
    expect(broadcastRequestExtensionConnectMock).toHaveBeenCalledWith('ext-test-id')
    expect(probeWebsiteSignedInMock).not.toHaveBeenCalled()
    expect(openWebsiteAccountConnectPageMock).not.toHaveBeenCalled()
    expect(openWebsiteAccountConnectPagePassiveMock).not.toHaveBeenCalled()
    expect(writePassiveWebsiteConnectAttemptMock).toHaveBeenNthCalledWith(1, {
      pairKey: 'anon-user|22222222-2222-4222-8222-222222222222',
      at: expect.any(Number),
      outcome: 'started'
    })
    expect(writePassiveWebsiteConnectAttemptMock).toHaveBeenNthCalledWith(2, {
      pairKey: 'anon-user|22222222-2222-4222-8222-222222222222',
      at: expect.any(Number),
      outcome: 'ok'
    })
  })

  it('匿名 device + UI 态 signedOut：不广播、不开标签、不 probe', async () => {
    readWebsiteAuthUiStateMock.mockResolvedValue({
      signedIn: false,
      at: Date.now()
    })

    await maybePassiveConnectWebsiteAccount()

    expect(broadcastRequestExtensionConnectMock).not.toHaveBeenCalled()
    expect(openWebsiteAccountConnectPageMock).not.toHaveBeenCalled()
    expect(openWebsiteAccountConnectPagePassiveMock).not.toHaveBeenCalled()
    expect(probeWebsiteSignedInMock).not.toHaveBeenCalled()
    expect(writePassiveWebsiteConnectAttemptMock).not.toHaveBeenCalled()
  })

  it('匿名 device + UI 态 null + probe false：不广播、不开标签，写 failed', async () => {
    readWebsiteAuthUiStateMock.mockResolvedValue(null)
    probeWebsiteSignedInMock.mockResolvedValue(false)

    await maybePassiveConnectWebsiteAccount()

    expect(broadcastRequestExtensionConnectMock).not.toHaveBeenCalled()
    expect(openWebsiteAccountConnectPageMock).not.toHaveBeenCalled()
    expect(openWebsiteAccountConnectPagePassiveMock).not.toHaveBeenCalled()
    expect(writePassiveWebsiteConnectAttemptMock).toHaveBeenCalledWith({
      pairKey: 'anon-user|probe',
      at: expect.any(Number),
      outcome: 'failed'
    })
  })

  it('匿名 device + UI 态 null + probe true + Port 0：被动开标签并关闭', async () => {
    readWebsiteAuthUiStateMock.mockResolvedValue(null)
    probeWebsiteSignedInMock.mockResolvedValue(true)
    getUiBridgePortCountMock.mockReturnValue(0)
    broadcastRequestExtensionConnectMock.mockReturnValue(0)
    openWebsiteAccountConnectPagePassiveMock.mockResolvedValue(77)

    let storageListener:
      ((changes: Record<string, chrome.storage.StorageChange>, area: string) => void) | undefined
    vi.stubGlobal('chrome', {
      runtime: { id: 'ext-test-id' },
      tabs: { remove: tabsRemoveMock },
      storage: {
        onChanged: {
          addListener: vi.fn((listener: typeof storageListener extends infer T ? T : never) => {
            storageListener = listener
          }),
          removeListener: vi.fn()
        }
      }
    })

    beginUiBridgeConnectWaitMock.mockImplementation(() => {
      // 无 Port：靠 storage 变化完成
    })

    const done = maybePassiveConnectWebsiteAccount()
    await vi.waitFor(() => {
      expect(openWebsiteAccountConnectPagePassiveMock).toHaveBeenCalled()
    })
    // 等 openConnectFallback 的 then 写入 passiveTabId
    await Promise.resolve()
    await Promise.resolve()
    expect(openWebsiteAccountConnectPageMock).not.toHaveBeenCalled()

    storageListener?.(
      {
        [DEVICE_SESSION_STORAGE_KEY]: {
          newValue: {
            userId: 'real-user',
            isAnonymous: false,
            deviceToken: 'ydt_' + 'r'.repeat(64),
            deviceId: 'dev-real',
            createdAt: new Date().toISOString()
          }
        }
      },
      'local'
    )

    await done

    expect(tabsRemoveMock).toHaveBeenCalledWith(77)
    expect(writePassiveWebsiteConnectAttemptMock).toHaveBeenNthCalledWith(2, {
      pairKey: 'anon-user|probe',
      at: expect.any(Number),
      outcome: 'ok'
    })
  })

  it('真实 device：不广播、不开标签、不 probe', async () => {
    getDeviceSessionMock.mockResolvedValue({
      ...anonDevice,
      userId: 'real-user',
      isAnonymous: false
    })

    await maybePassiveConnectWebsiteAccount()

    expect(broadcastRequestExtensionConnectMock).not.toHaveBeenCalled()
    expect(openWebsiteAccountConnectPageMock).not.toHaveBeenCalled()
    expect(openWebsiteAccountConnectPagePassiveMock).not.toHaveBeenCalled()
    expect(probeWebsiteSignedInMock).not.toHaveBeenCalled()
    expect(readWebsiteAuthUiStateMock).not.toHaveBeenCalled()
  })

  it('匿名 device + 真实 legacy 会话：不广播、不开标签', async () => {
    getAuthSessionMock.mockResolvedValue({
      accessToken: 'at',
      refreshToken: 'rt',
      userId: 'legacy-user'
    })
    readWebsiteAuthUiStateMock.mockResolvedValue({
      signedIn: true,
      userId: '22222222-2222-4222-8222-222222222222',
      at: Date.now()
    })

    await maybePassiveConnectWebsiteAccount()

    expect(broadcastRequestExtensionConnectMock).not.toHaveBeenCalled()
    expect(openWebsiteAccountConnectPageMock).not.toHaveBeenCalled()
    expect(openWebsiteAccountConnectPagePassiveMock).not.toHaveBeenCalled()
    expect(readWebsiteAuthUiStateMock).not.toHaveBeenCalled()
  })

  it('shouldSkip 返回 true：不广播、不开标签', async () => {
    readWebsiteAuthUiStateMock.mockResolvedValue({
      signedIn: true,
      userId: '22222222-2222-4222-8222-222222222222',
      at: Date.now()
    })
    shouldSkipPassiveConnectAttemptMock.mockReturnValue(true)

    await maybePassiveConnectWebsiteAccount()

    expect(broadcastRequestExtensionConnectMock).not.toHaveBeenCalled()
    expect(openWebsiteAccountConnectPageMock).not.toHaveBeenCalled()
    expect(openWebsiteAccountConnectPagePassiveMock).not.toHaveBeenCalled()
    expect(writePassiveWebsiteConnectAttemptMock).not.toHaveBeenCalled()
  })

  it('onResult account_mismatch：终态记录写 mismatch', async () => {
    readWebsiteAuthUiStateMock.mockResolvedValue({
      signedIn: true,
      userId: '22222222-2222-4222-8222-222222222222',
      at: Date.now()
    })
    beginUiBridgeConnectWaitMock.mockImplementation(
      (handlers: { onResult: (status: string) => void }) => {
        queueMicrotask(() => handlers.onResult('account_mismatch'))
      }
    )

    await maybePassiveConnectWebsiteAccount()

    expect(writePassiveWebsiteConnectAttemptMock).toHaveBeenNthCalledWith(2, {
      pairKey: 'anon-user|22222222-2222-4222-8222-222222222222',
      at: expect.any(Number),
      outcome: 'mismatch'
    })
  })

  it('手动路径回归：Port 0 调 openWebsiteAccountConnectPage 且不调 Passive', async () => {
    getUiBridgePortCountMock.mockReturnValue(0)
    broadcastRequestExtensionConnectMock.mockReturnValue(0)
    openWebsiteAccountConnectPageMock.mockResolvedValue(undefined)
    beginUiBridgeConnectWaitMock.mockImplementation(
      (handlers: { onResult: (status: string) => void }) => {
        queueMicrotask(() => handlers.onResult('ok'))
      }
    )

    const result = await handleAuthConnectWebsite()
    expect(result).toEqual({ ok: true, path: 'account_tab' })
    expect(openWebsiteAccountConnectPageMock).toHaveBeenCalled()
    expect(openWebsiteAccountConnectPagePassiveMock).not.toHaveBeenCalled()
  })

  it('probe false 写 failed 后再次触发不 probe 不开标签', async () => {
    readWebsiteAuthUiStateMock.mockResolvedValue(null)
    probeWebsiteSignedInMock.mockResolvedValue(false)
    shouldSkipPassiveConnectAttemptMock.mockReturnValueOnce(false).mockReturnValueOnce(true)

    await maybePassiveConnectWebsiteAccount()
    expect(probeWebsiteSignedInMock).toHaveBeenCalledTimes(1)
    expect(writePassiveWebsiteConnectAttemptMock).toHaveBeenCalledWith({
      pairKey: 'anon-user|probe',
      at: expect.any(Number),
      outcome: 'failed'
    })

    probeWebsiteSignedInMock.mockClear()
    broadcastRequestExtensionConnectMock.mockClear()
    openWebsiteAccountConnectPagePassiveMock.mockClear()

    await maybePassiveConnectWebsiteAccount()
    expect(probeWebsiteSignedInMock).not.toHaveBeenCalled()
    expect(broadcastRequestExtensionConnectMock).not.toHaveBeenCalled()
    expect(openWebsiteAccountConnectPagePassiveMock).not.toHaveBeenCalled()
  })

  it('probe 冷却后再次触发会 probe', async () => {
    readWebsiteAuthUiStateMock.mockResolvedValue(null)
    probeWebsiteSignedInMock.mockResolvedValue(false)
    shouldSkipPassiveConnectAttemptMock.mockReturnValue(false)

    await maybePassiveConnectWebsiteAccount()
    expect(probeWebsiteSignedInMock).toHaveBeenCalledTimes(1)

    await maybePassiveConnectWebsiteAccount()
    expect(probeWebsiteSignedInMock).toHaveBeenCalledTimes(2)
  })

  it('probe true 不被先前 failed 挡（skip 通过后直接接通）', async () => {
    readWebsiteAuthUiStateMock.mockResolvedValue(null)
    readPassiveWebsiteConnectAttemptMock.mockResolvedValue({
      pairKey: 'anon-user|probe',
      at: Date.now() - 400_000,
      outcome: 'failed'
    })
    shouldSkipPassiveConnectAttemptMock.mockReturnValue(false)
    probeWebsiteSignedInMock.mockResolvedValue(true)
    beginUiBridgeConnectWaitMock.mockImplementation(
      (handlers: { onResult: (status: string) => void }) => {
        queueMicrotask(() => handlers.onResult('ok'))
      }
    )

    await maybePassiveConnectWebsiteAccount()

    expect(probeWebsiteSignedInMock).toHaveBeenCalledTimes(1)
    expect(broadcastRequestExtensionConnectMock).toHaveBeenCalledTimes(1)
    expect(writePassiveWebsiteConnectAttemptMock).toHaveBeenNthCalledWith(1, {
      pairKey: 'anon-user|probe',
      at: expect.any(Number),
      outcome: 'started'
    })
    expect(writePassiveWebsiteConnectAttemptMock).toHaveBeenNthCalledWith(2, {
      pairKey: 'anon-user|probe',
      at: expect.any(Number),
      outcome: 'ok'
    })
  })

  it('并发两次 maybePassive 只广播一次', async () => {
    readWebsiteAuthUiStateMock.mockResolvedValue({
      signedIn: true,
      userId: '22222222-2222-4222-8222-222222222222',
      at: Date.now()
    })
    let releaseResult: ((status: string) => void) | undefined
    beginUiBridgeConnectWaitMock.mockImplementation(
      (handlers: { onResult: (status: string) => void }) => {
        releaseResult = handlers.onResult
      }
    )

    const p1 = maybePassiveConnectWebsiteAccount()
    const p2 = maybePassiveConnectWebsiteAccount()
    await vi.waitFor(() => {
      expect(broadcastRequestExtensionConnectMock).toHaveBeenCalledTimes(1)
    })
    releaseResult?.('ok')
    await Promise.all([p1, p2])

    expect(broadcastRequestExtensionConnectMock).toHaveBeenCalledTimes(1)
  })

  it('finish 先于 tabId 返回时标签被关闭', async () => {
    readWebsiteAuthUiStateMock.mockResolvedValue(null)
    probeWebsiteSignedInMock.mockResolvedValue(true)
    getUiBridgePortCountMock.mockReturnValue(0)
    broadcastRequestExtensionConnectMock.mockReturnValue(0)

    let resolveTab: ((tabId: number) => void) | undefined
    openWebsiteAccountConnectPagePassiveMock.mockImplementation(
      () =>
        new Promise<number>(resolve => {
          resolveTab = resolve
        })
    )

    beginUiBridgeConnectWaitMock.mockImplementation(
      (handlers: { onResult: (status: string) => void }) => {
        queueMicrotask(() => handlers.onResult('ok'))
      }
    )

    const done = maybePassiveConnectWebsiteAccount()
    await vi.waitFor(() => {
      expect(openWebsiteAccountConnectPagePassiveMock).toHaveBeenCalled()
    })
    // 先等 finish（bridge onResult ok）；此时 tabId 尚未返回
    await done
    expect(tabsRemoveMock).not.toHaveBeenCalled()

    resolveTab?.(88)
    await vi.waitFor(() => {
      expect(tabsRemoveMock).toHaveBeenCalledWith(88)
    })
  })

  it('手动 join 被动失败后新跑手动路径', async () => {
    readWebsiteAuthUiStateMock.mockResolvedValue({
      signedIn: true,
      userId: '22222222-2222-4222-8222-222222222222',
      at: Date.now()
    })
    getUiBridgePortCountMock.mockReturnValue(1)
    broadcastRequestExtensionConnectMock.mockReturnValue(1)

    let passiveResult: ((status: string) => void) | undefined
    beginUiBridgeConnectWaitMock.mockImplementationOnce(
      (handlers: { onResult: (status: string) => void }) => {
        passiveResult = handlers.onResult
      }
    )

    const passiveDone = maybePassiveConnectWebsiteAccount()
    await vi.waitFor(() => {
      expect(broadcastRequestExtensionConnectMock).toHaveBeenCalledTimes(1)
    })

    openWebsiteAccountConnectPageMock.mockResolvedValue(undefined)
    beginUiBridgeConnectWaitMock.mockImplementation(
      (handlers: { onResult: (status: string) => void }) => {
        queueMicrotask(() => handlers.onResult('ok'))
      }
    )

    const manualPromise = handleAuthConnectWebsite()
    // 被动失败 → 手动应新跑前台路径
    passiveResult?.('account_mismatch')
    await passiveDone

    const manualResult = await manualPromise
    expect(manualResult).toEqual({ ok: true, path: 'bridge' })
    expect(openWebsiteAccountConnectPageMock).not.toHaveBeenCalled()
    // 第二次广播来自手动路径
    expect(broadcastRequestExtensionConnectMock).toHaveBeenCalledTimes(2)
  })
})
