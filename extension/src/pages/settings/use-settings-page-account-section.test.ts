/**
 * 账号与同步分区首帧门禁：accountSectionState / known 标志 / loadHostedQuota 保留旧值。
 */
import { effectScope, type EffectScope } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const fetchAuthStateMock = vi.hoisted(() => vi.fn())
const fetchSyncStatusMock = vi.hoisted(() => vi.fn())
const fetchSubscriptionStatusMock = vi.hoisted(() => vi.fn())
const fetchUserSettingsMock = vi.hoisted(() => vi.fn())
const fetchExtensionCommandsMock = vi.hoisted(() => vi.fn())
const fetchChromeBookmarkImportStatusMock = vi.hoisted(() => vi.fn())
const fetchBehaviorHistoryImportStatusMock = vi.hoisted(() => vi.fn())
const fetchThirdPartyCorpusSummaryMock = vi.hoisted(() => vi.fn())
const fetchLoginMigrationStatusMock = vi.hoisted(() => vi.fn())
const fetchAiHostedQuotaMock = vi.hoisted(() => vi.fn())
const showToastErrorMock = vi.hoisted(() => vi.fn())

vi.mock('@/infrastructure/messaging/background-client', () => ({
  ackPrivacyNotice: vi.fn(),
  authSignIn: vi.fn(),
  authSignOut: vi.fn(),
  clearLocalMemory: vi.fn(),
  clearLocalRecallAdaptation: vi.fn(),
  deleteAccount: vi.fn(),
  deleteCloudMemory: vi.fn(),
  clearBehaviorHistoryMessage: vi.fn(),
  ensureChromeBookmarksImportedMessage: vi.fn(),
  exportLocalMemory: vi.fn(),
  fetchBehaviorHistoryImportStatus: (...args: unknown[]) =>
    fetchBehaviorHistoryImportStatusMock(...args),
  importBehaviorHistoryMessage: vi.fn(),
  fetchAuthState: (...args: unknown[]) => fetchAuthStateMock(...args),
  fetchChromeBookmarkImportStatus: (...args: unknown[]) =>
    fetchChromeBookmarkImportStatusMock(...args),
  fetchExtensionCommands: (...args: unknown[]) => fetchExtensionCommandsMock(...args),
  fetchSubscriptionStatus: (...args: unknown[]) => fetchSubscriptionStatusMock(...args),
  fetchSyncStatus: (...args: unknown[]) => fetchSyncStatusMock(...args),
  fetchUserSettings: (...args: unknown[]) => fetchUserSettingsMock(...args),
  listMemoryItems: vi.fn(),
  openChromeShortcutsPage: vi.fn(),
  fetchAiHostedQuota: (...args: unknown[]) => fetchAiHostedQuotaMock(...args),
  fetchDualThreadLearningStatus: vi.fn(async () => ({ ok: false })),
  deleteDualThreadContributedSketches: vi.fn(),
  setSyncEnabled: vi.fn(),
  setMcpReadOnly: vi.fn(),
  runIncrementalMemorySync: vi.fn(),
  updateUserSettings: vi.fn(),
  importLocalMemory: vi.fn(),
  importThirdPartyCorpus: vi.fn(),
  fetchThirdPartyCorpusSummary: (...args: unknown[]) => fetchThirdPartyCorpusSummaryMock(...args),
  deleteThirdPartyCorpusBySource: vi.fn(),
  fetchLoginMigrationStatus: (...args: unknown[]) => fetchLoginMigrationStatusMock(...args),
  resolveLoginMigration: vi.fn()
}))

vi.mock('@/infrastructure/i18n/t', () => ({
  t: (key: string, substitutions?: string[]) =>
    substitutions?.length ? `${key}:${substitutions.join(',')}` : key
}))

vi.mock('@/infrastructure/i18n/background-error', () => ({
  tAccountSyncError: (code: string) => code,
  tChromeBookmarkImportError: (code: string) => code,
  tCommandsError: (code: string) => code,
  tImportError: (code: string) => code,
  tLocalMemoryImportError: (code: string) => code,
  tSettingsError: (code: string) => code,
  tThirdPartyImportError: (code: string) => code
}))

vi.mock('@/infrastructure/ui/use-app-toast', () => ({
  useAppToast: () => ({
    success: vi.fn(),
    error: showToastErrorMock
  })
}))

vi.mock('@/infrastructure/auth/watch-auth-session-storage', () => ({
  watchAuthSessionStorage: () => () => {}
}))

vi.mock('@/infrastructure/auth/watch-website-auth-ui-storage', () => ({
  watchWebsiteAuthUiStorage: () => () => {}
}))

vi.mock('@/infrastructure/auth/website-auth-ui-storage', () => ({
  readWebsiteAuthUiState: vi.fn(async () => null)
}))

vi.mock('@/infrastructure/browser/browser-online', () => ({
  readBrowserOnline: () => true
}))

vi.mock('@/infrastructure/browser/website-page', () => ({
  getWebsiteBaseUrl: () => 'https://yiveno.com'
}))

import {
  resolveUninstallSyncCaution,
  shouldShowAccountSyncFacts,
  shouldShowAccountSyncProHint,
  useSettingsPage
} from '@/pages/settings/use-settings-page'

type Harness = {
  api: ReturnType<typeof useSettingsPage>
  scope: EffectScope
}

function mountPage(): Harness {
  const scope = effectScope()
  const api = scope.run(() => useSettingsPage())!
  return { api, scope }
}

function okAuthState(overrides?: Record<string, unknown>) {
  return {
    ok: true,
    signedIn: true,
    isAnonymous: false,
    email: 'a@example.com',
    displayName: 'A',
    binding: { accountId: 'acc-1' },
    syncPrefs: { enabled: false },
    ...overrides
  }
}

function okSyncStatus(overrides?: Record<string, unknown>) {
  return {
    ok: true,
    syncEnabled: false,
    localCount: 3,
    accountOwnerCount: 3,
    localProfileOwnerCount: 0,
    remoteCount: 1,
    lastPulledAt: null,
    privacyNoticeAcked: true,
    pendingPushCount: 0,
    localSyncableCount: 3,
    ...overrides
  }
}

describe('账号与同步分区首帧门禁', () => {
  let harness: Harness | null = null

  beforeEach(() => {
    fetchAuthStateMock.mockReset()
    fetchSyncStatusMock.mockReset()
    fetchSubscriptionStatusMock.mockReset()
    fetchUserSettingsMock.mockReset()
    fetchExtensionCommandsMock.mockReset()
    fetchChromeBookmarkImportStatusMock.mockReset()
    fetchBehaviorHistoryImportStatusMock.mockReset()
    fetchThirdPartyCorpusSummaryMock.mockReset()
    fetchLoginMigrationStatusMock.mockReset()
    fetchAiHostedQuotaMock.mockReset()
    showToastErrorMock.mockReset()

    fetchUserSettingsMock.mockResolvedValue({ ok: false })
    fetchExtensionCommandsMock.mockResolvedValue({ ok: false })
    fetchChromeBookmarkImportStatusMock.mockResolvedValue({ ok: false })
    fetchBehaviorHistoryImportStatusMock.mockResolvedValue({ ok: false })
    fetchThirdPartyCorpusSummaryMock.mockResolvedValue({ ok: false })
    fetchLoginMigrationStatusMock.mockResolvedValue({
      ok: true,
      pending: false,
      excerptCount: 0,
      bookmarkCount: 0,
      recommendedAction: 'import'
    })
  })

  afterEach(() => {
    harness?.scope.stop()
    harness = null
  })

  it('首轮 fetchAuthState 失败 → accountSectionState=error', async () => {
    fetchAuthStateMock.mockResolvedValue({ ok: false, errorCode: 'AUTH_STATE_READ_FAILED' })

    harness = mountPage()
    expect(harness.api.accountSectionState.value).toBe('loading')

    await harness.api.loadSyncContext()

    expect(harness.api.accountSectionState.value).toBe('error')
    expect(harness.api.syncStatusKnown.value).toBe(false)
    expect(harness.api.subscriptionKnown.value).toBe(false)
    expect(showToastErrorMock).toHaveBeenCalled()
  })

  it('首轮 auth 抛错 → accountSectionState=error', async () => {
    fetchAuthStateMock.mockRejectedValue(new Error('network'))

    harness = mountPage()
    await harness.api.loadSyncContext()

    expect(harness.api.accountSectionState.value).toBe('error')
  })

  it('子加载部分失败 → ready，known 标志为 false；模板条件不渲染假计数与 Pro 提示', async () => {
    fetchAuthStateMock.mockResolvedValue(okAuthState())
    fetchSyncStatusMock.mockResolvedValue({ ok: false, errorCode: 'SYNC_STATUS_READ_FAILED' })
    fetchSubscriptionStatusMock.mockResolvedValue({
      ok: false,
      errorCode: 'SUBSCRIPTION_STATUS_READ_FAILED'
    })
    fetchAiHostedQuotaMock.mockResolvedValue({ ok: false, errorCode: 'QUOTA_READ_FAILED' })

    harness = mountPage()
    await harness.api.loadSyncContext()

    expect(harness.api.accountSectionState.value).toBe('ready')
    expect(harness.api.signedIn.value).toBe(true)
    expect(harness.api.syncStatusKnown.value).toBe(false)
    expect(harness.api.subscriptionKnown.value).toBe(false)
    expect(harness.api.subscriptionIsPro.value).toBe(false)
    expect(harness.api.hostedQuotaState.value).toBe('error')
    expect(harness.api.hostedQuotaError.value).toBe('QUOTA_READ_FAILED')
    expect(harness.api.syncStatusState.value).toBe('error')

    expect(shouldShowAccountSyncFacts({ syncStatusKnown: harness.api.syncStatusKnown.value })).toBe(
      false
    )
    expect(
      shouldShowAccountSyncProHint({
        subscriptionKnown: harness.api.subscriptionKnown.value,
        signedIn: harness.api.signedIn.value,
        subscriptionIsPro: harness.api.subscriptionIsPro.value
      })
    ).toBe(false)
  })

  it('auth settle 后即 ready，不等待慢速配额（并行独立）', async () => {
    type QuotaOk = {
      ok: true
      quota: {
        tier: 'free'
        used: number
        limit: number
        remaining: number
        dailyUsed: number
        dailyLimit: number
      }
    }
    let resolveQuota = (_value: QuotaOk): void => {
      throw new Error('配额 resolver 尚未挂上')
    }
    fetchAuthStateMock.mockResolvedValue(okAuthState())
    fetchSyncStatusMock.mockResolvedValue(okSyncStatus())
    fetchSubscriptionStatusMock.mockResolvedValue({
      ok: true,
      snapshot: { isPro: false, fetchedAt: Date.now(), source: 'cache' }
    })
    fetchAiHostedQuotaMock.mockImplementation(
      () =>
        new Promise<QuotaOk>(resolve => {
          resolveQuota = resolve
        })
    )

    harness = mountPage()
    const pending = harness.api.loadSyncContext()
    // 让出微任务：auth / sync / subscription settle，配额仍挂起
    await Promise.resolve()
    await Promise.resolve()
    await vi.waitFor(() => {
      expect(harness!.api.accountSectionState.value).toBe('ready')
    })
    expect(harness.api.hostedQuotaState.value).toBe('loading')

    resolveQuota({
      ok: true,
      quota: {
        tier: 'free',
        used: 1,
        limit: 10,
        remaining: 9,
        dailyUsed: 0,
        dailyLimit: 5
      }
    })
    await pending
    expect(harness.api.hostedQuotaState.value).toBe('ready')
    expect(harness.api.hostedQuotaUsed.value).toBe(1)
  })

  it('匿名配额失败 → hostedQuotaError 非空（不再静默）', async () => {
    fetchAuthStateMock.mockResolvedValue(okAuthState({ isAnonymous: true }))
    fetchSyncStatusMock.mockResolvedValue(okSyncStatus())
    fetchSubscriptionStatusMock.mockResolvedValue({
      ok: true,
      snapshot: { isPro: false, fetchedAt: Date.now(), source: 'cache' }
    })
    fetchAiHostedQuotaMock.mockResolvedValue({ ok: false, errorCode: 'QUOTA_READ_FAILED' })

    harness = mountPage()
    await harness.api.loadSyncContext()

    expect(harness.api.isAnonymous.value).toBe(true)
    expect(harness.api.hostedQuotaState.value).toBe('error')
    expect(harness.api.hostedQuotaError.value).toBe('QUOTA_READ_FAILED')
  })

  it('子加载全成功 → ready + known，可渲染计数与（非 Pro）提示', async () => {
    fetchAuthStateMock.mockResolvedValue(okAuthState())
    fetchSyncStatusMock.mockResolvedValue(okSyncStatus())
    fetchSubscriptionStatusMock.mockResolvedValue({
      ok: true,
      snapshot: { isPro: false, fetchedAt: Date.now(), source: 'cache' }
    })
    fetchAiHostedQuotaMock.mockResolvedValue({
      ok: true,
      quota: {
        tier: 'free',
        used: 1,
        limit: 10,
        remaining: 9,
        dailyUsed: 0,
        dailyLimit: 5
      }
    })

    harness = mountPage()
    await harness.api.loadSyncContext()

    expect(harness.api.accountSectionState.value).toBe('ready')
    expect(harness.api.syncStatusKnown.value).toBe(true)
    expect(harness.api.subscriptionKnown.value).toBe(true)
    expect(harness.api.syncLocalCount.value).toBe(3)
    expect(harness.api.syncRemoteCount.value).toBe(1)
    expect(shouldShowAccountSyncFacts({ syncStatusKnown: harness.api.syncStatusKnown.value })).toBe(
      true
    )
    expect(
      shouldShowAccountSyncProHint({
        subscriptionKnown: harness.api.subscriptionKnown.value,
        signedIn: harness.api.signedIn.value,
        subscriptionIsPro: harness.api.subscriptionIsPro.value
      })
    ).toBe(true)
  })

  it('Pro 账号 subscriptionKnown 后不渲染 Pro 提示', () => {
    expect(
      shouldShowAccountSyncProHint({
        subscriptionKnown: true,
        signedIn: true,
        subscriptionIsPro: true
      })
    ).toBe(false)
  })

  it('loadHostedQuota 失败保留旧配额值', async () => {
    fetchAuthStateMock.mockResolvedValue(okAuthState())
    fetchSyncStatusMock.mockResolvedValue(okSyncStatus())
    fetchSubscriptionStatusMock.mockResolvedValue({
      ok: true,
      snapshot: { isPro: true, fetchedAt: Date.now(), source: 'cache' }
    })
    fetchAiHostedQuotaMock.mockResolvedValueOnce({
      ok: true,
      quota: {
        tier: 'pro',
        used: 2,
        limit: 100,
        remaining: 98,
        dailyUsed: 1,
        dailyLimit: 20
      }
    })

    harness = mountPage()
    await harness.api.loadSyncContext()
    expect(harness.api.hostedQuotaUsed.value).toBe(2)
    expect(harness.api.hostedQuotaLimit.value).toBe(100)
    expect(harness.api.hostedQuotaText.value).toContain('settings_ai_quota_summary')

    fetchAiHostedQuotaMock.mockResolvedValueOnce({ ok: false, errorCode: 'QUOTA_READ_FAILED' })
    await harness.api.loadHostedQuota()

    expect(harness.api.hostedQuotaUsed.value).toBe(2)
    expect(harness.api.hostedQuotaLimit.value).toBe(100)
    expect(harness.api.hostedQuotaText.value).toContain('settings_ai_quota_summary')
    expect(harness.api.hostedQuotaError.value).toBe('QUOTA_READ_FAILED')
  })

  it('非首轮刷新 auth 失败不回退 ready', async () => {
    fetchAuthStateMock.mockResolvedValueOnce(okAuthState())
    fetchSyncStatusMock.mockResolvedValue(okSyncStatus())
    fetchSubscriptionStatusMock.mockResolvedValue({
      ok: true,
      snapshot: { isPro: true, fetchedAt: Date.now(), source: 'cache' }
    })
    fetchAiHostedQuotaMock.mockResolvedValue({ ok: false })

    harness = mountPage()
    await harness.api.loadSyncContext()
    expect(harness.api.accountSectionState.value).toBe('ready')
    expect(harness.api.syncStatusKnown.value).toBe(true)

    fetchAuthStateMock.mockResolvedValueOnce({ ok: false, errorCode: 'AUTH_STATE_READ_FAILED' })
    await harness.api.loadSyncContext()

    expect(harness.api.accountSectionState.value).toBe('ready')
    expect(harness.api.syncStatusKnown.value).toBe(true)
  })

  it('卸载提示：未知态 / 警告态 / 已同步 / 分流态', async () => {
    expect(
      resolveUninstallSyncCaution({
        syncStatusKnown: false,
        signedIn: true,
        syncEnabled: true,
        pendingPushCount: 0,
        localSyncableCount: 0
      })
    ).toBe('unknown')

    expect(
      resolveUninstallSyncCaution({
        syncStatusKnown: true,
        signedIn: true,
        syncEnabled: true,
        pendingPushCount: 2,
        localSyncableCount: 5
      })
    ).toBe('pending_push')

    expect(
      resolveUninstallSyncCaution({
        syncStatusKnown: true,
        signedIn: true,
        syncEnabled: true,
        pendingPushCount: 0,
        localSyncableCount: 5
      })
    ).toBe('all_synced')

    expect(
      resolveUninstallSyncCaution({
        syncStatusKnown: true,
        signedIn: false,
        syncEnabled: false,
        pendingPushCount: 0,
        localSyncableCount: 4
      })
    ).toBe('local_only_risk')

    expect(
      resolveUninstallSyncCaution({
        syncStatusKnown: true,
        signedIn: true,
        syncEnabled: false,
        pendingPushCount: 0,
        localSyncableCount: 0
      })
    ).toBe('local_only_ok')

    fetchAuthStateMock.mockResolvedValue(okAuthState({ syncPrefs: { enabled: true } }))
    fetchSyncStatusMock.mockResolvedValue(
      okSyncStatus({ syncEnabled: true, pendingPushCount: 2, localSyncableCount: 5 })
    )
    fetchSubscriptionStatusMock.mockResolvedValue({
      ok: true,
      snapshot: { isPro: true, fetchedAt: Date.now(), source: 'cache' }
    })
    fetchAiHostedQuotaMock.mockResolvedValue({ ok: false })

    harness = mountPage()
    await harness.api.loadSyncContext()
    expect(harness.api.pendingPushCount.value).toBe(2)
    expect(harness.api.localSyncableCount.value).toBe(5)
    expect(harness.api.uninstallSyncCautionKind.value).toBe('pending_push')
  })
})
