import { beforeEach, describe, expect, it, vi } from 'vitest'

const {
  getWorkerApiAccessTokenMock,
  getUserSettingsMock,
  setClueLlmCompleterMock,
  setClueLlmCompleterDetailedMock,
  getClueLlmCompleterMock,
  createHostedMock,
  createHostedDetailedMock,
  createClueMock,
  createClueDetailedMock
} = vi.hoisted(() => ({
  getWorkerApiAccessTokenMock: vi.fn(),
  getUserSettingsMock: vi.fn(),
  setClueLlmCompleterMock: vi.fn(),
  setClueLlmCompleterDetailedMock: vi.fn(),
  getClueLlmCompleterMock: vi.fn(() => null),
  createHostedMock: vi.fn(() => 'hosted'),
  createHostedDetailedMock: vi.fn(() => 'hosted-detailed'),
  createClueMock: vi.fn(() => 'clue-ip'),
  createClueDetailedMock: vi.fn(() => 'clue-ip-detailed')
}))

vi.mock('@/infrastructure/identity/worker-api-access-token', () => ({
  getWorkerApiAccessToken: getWorkerApiAccessTokenMock
}))

vi.mock('@/infrastructure/settings/user-settings-service', () => ({
  getUserSettings: getUserSettingsMock
}))

vi.mock('@/application/recall/clue-llm-completer-registry', () => ({
  setClueLlmCompleter: setClueLlmCompleterMock,
  setClueLlmCompleterDetailed: setClueLlmCompleterDetailedMock,
  getClueLlmCompleter: getClueLlmCompleterMock,
  getClueLlmCompleterDetailed: vi.fn(() => null)
}))

vi.mock('@/infrastructure/ai/hosted-clue-understand-api-client', () => ({
  createHostedClueUnderstandApiCompleter: createHostedMock,
  createHostedClueUnderstandApiCompleterDetailed: createHostedDetailedMock
}))

vi.mock('@/infrastructure/ai/clue-understand-api-client', () => ({
  createClueUnderstandApiCompleter: createClueMock,
  createClueUnderstandApiCompleterDetailed: createClueDetailedMock
}))

import {
  ensureClueLlmCompleterReady,
  refreshClueLlmCompleterFromDevConfig,
  resetClueLlmCompleterEnsureForTests
} from '@/application/recall/refresh-clue-llm-completer'

describe('refreshClueLlmCompleterFromDevConfig · device token', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    resetClueLlmCompleterEnsureForTests()
    getUserSettingsMock.mockResolvedValue({ aiFeaturesEnabled: true })
  })

  it('有 device token → hosted 分支（不再读 yiveno.dev.clueLlm）', async () => {
    getWorkerApiAccessTokenMock.mockResolvedValue('ydt_' + 'h'.repeat(64))
    await refreshClueLlmCompleterFromDevConfig()
    expect(createHostedMock).toHaveBeenCalled()
    expect(setClueLlmCompleterMock).toHaveBeenCalledWith('hosted')
    expect(createClueMock).not.toHaveBeenCalled()
  })

  it('无 token → 不走 hosted（生产 rules / DEV IP）', async () => {
    getWorkerApiAccessTokenMock.mockResolvedValue(null)
    await refreshClueLlmCompleterFromDevConfig()
    expect(createHostedMock).not.toHaveBeenCalled()
  })

  it('透传 settings 时不再 getUserSettings', async () => {
    getWorkerApiAccessTokenMock.mockResolvedValue('ydt_' + 'h'.repeat(64))
    await refreshClueLlmCompleterFromDevConfig({
      settings: { aiFeaturesEnabled: true } as never
    })
    expect(getUserSettingsMock).not.toHaveBeenCalled()
    expect(createHostedMock).toHaveBeenCalled()
  })

  it('ensureClueLlmCompleterReady single-flight 只 refresh 一次', async () => {
    getWorkerApiAccessTokenMock.mockResolvedValue('ydt_' + 'h'.repeat(64))
    await Promise.all([ensureClueLlmCompleterReady(), ensureClueLlmCompleterReady()])
    expect(createHostedMock).toHaveBeenCalledTimes(1)
    await ensureClueLlmCompleterReady()
    expect(createHostedMock).toHaveBeenCalledTimes(1)
  })
})
