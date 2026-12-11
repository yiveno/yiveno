/**
 * 云端需求默认走试用令牌（匿名路径本批不默认触发）。
 */

import { beforeEach, describe, expect, it, vi } from 'vitest'

const {
  ensureTrialTokenMock,
  getWorkerApiAccessTokenMock,
  getAuthSessionMock,
  getUserSettingsMock,
  refreshClueLlmCompleterFromDevConfigMock,
  scheduleSilentMemoryEmbeddingMaintenanceMock
} = vi.hoisted(() => ({
  ensureTrialTokenMock: vi.fn(),
  getWorkerApiAccessTokenMock: vi.fn(),
  getAuthSessionMock: vi.fn(),
  getUserSettingsMock: vi.fn(),
  refreshClueLlmCompleterFromDevConfigMock: vi.fn(),
  scheduleSilentMemoryEmbeddingMaintenanceMock: vi.fn()
}))

vi.mock('@/infrastructure/auth/ensure-trial-token', () => ({
  ensureTrialToken: ensureTrialTokenMock
}))
vi.mock('@/infrastructure/identity/worker-api-access-token', () => ({
  getWorkerApiAccessToken: getWorkerApiAccessTokenMock
}))
vi.mock('@/infrastructure/identity/auth-session-service', () => ({
  getAuthSession: getAuthSessionMock
}))
vi.mock('@/infrastructure/settings/user-settings-service', () => ({
  getUserSettings: getUserSettingsMock
}))
vi.mock('@/application/recall/refresh-clue-llm-completer', () => ({
  refreshClueLlmCompleterFromDevConfig: refreshClueLlmCompleterFromDevConfigMock
}))
vi.mock('@/application/memory/ensure-memory-embedding-maintenance', () => ({
  scheduleSilentMemoryEmbeddingMaintenance: scheduleSilentMemoryEmbeddingMaintenanceMock
}))
vi.mock('@/infrastructure/logging/logger', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() }
}))

import { requestAnonymousSessionForCloudNeed } from '@/application/auth/request-anonymous-session-for-cloud'

describe('requestAnonymousSessionForCloudNeed', () => {
  beforeEach(() => {
    ensureTrialTokenMock.mockReset()
    getWorkerApiAccessTokenMock.mockReset()
    getAuthSessionMock.mockReset()
    getUserSettingsMock.mockReset()
    refreshClueLlmCompleterFromDevConfigMock.mockReset()
    scheduleSilentMemoryEmbeddingMaintenanceMock.mockReset()
    getUserSettingsMock.mockResolvedValue({ aiFeaturesEnabled: true })
    getWorkerApiAccessTokenMock.mockResolvedValue(null)
    getAuthSessionMock.mockResolvedValue(null)
  })

  it('aiFeaturesEnabled=false → 不 ensure', async () => {
    getUserSettingsMock.mockResolvedValue({ aiFeaturesEnabled: false })
    requestAnonymousSessionForCloudNeed('test')
    await vi.waitFor(() => expect(getUserSettingsMock).toHaveBeenCalled())
    expect(ensureTrialTokenMock).not.toHaveBeenCalled()
  })

  it('已有 bearer → 不 ensure', async () => {
    getWorkerApiAccessTokenMock.mockResolvedValue('ydt_existing')
    requestAnonymousSessionForCloudNeed('test')
    await vi.waitFor(() => expect(getWorkerApiAccessTokenMock).toHaveBeenCalled())
    expect(ensureTrialTokenMock).not.toHaveBeenCalled()
  })

  it('无凭证 → ensureTrialToken；成功后补挂 AI', async () => {
    ensureTrialTokenMock.mockResolvedValue({
      status: 'ready',
      note: 'issued',
      session: { installId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa' }
    })
    requestAnonymousSessionForCloudNeed('recall_clue_llm')
    await vi.waitFor(() => expect(ensureTrialTokenMock).toHaveBeenCalledTimes(1))
    await vi.waitFor(() =>
      expect(refreshClueLlmCompleterFromDevConfigMock).toHaveBeenCalledTimes(1)
    )
    expect(scheduleSilentMemoryEmbeddingMaintenanceMock).toHaveBeenCalledWith('trial_token_ready')
  })

  it('ensure 失败 → 不补挂', async () => {
    ensureTrialTokenMock.mockResolvedValue({ status: 'failed', error: 'captcha_unavailable' })
    requestAnonymousSessionForCloudNeed('test')
    await vi.waitFor(() => expect(ensureTrialTokenMock).toHaveBeenCalled())
    await new Promise(r => setTimeout(r, 20))
    expect(refreshClueLlmCompleterFromDevConfigMock).not.toHaveBeenCalled()
  })
})
