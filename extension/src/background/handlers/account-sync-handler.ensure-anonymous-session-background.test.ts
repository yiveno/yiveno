import { beforeEach, describe, expect, it, vi } from 'vitest'

const { requestAnonymousSessionForCloudNeedMock } = vi.hoisted(() => ({
  requestAnonymousSessionForCloudNeedMock: vi.fn()
}))

vi.mock('@/application/auth/request-anonymous-session-for-cloud', () => ({
  requestAnonymousSessionForCloudNeed: requestAnonymousSessionForCloudNeedMock
}))

vi.mock('@/infrastructure/logging/flow-log', () => ({
  flowStart: () => 0,
  flowOk: vi.fn(),
  flowFail: vi.fn()
}))

import { handleEnsureAnonymousSessionBackground } from '@/background/handlers/account-sync-handler'

describe('handleEnsureAnonymousSessionBackground', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('触发 requestAnonymousSessionForCloudNeed(sidepanel_preparation) 并返回 ok', () => {
    const result = handleEnsureAnonymousSessionBackground()
    expect(result).toEqual({ ok: true })
    expect(requestAnonymousSessionForCloudNeedMock).toHaveBeenCalledTimes(1)
    expect(requestAnonymousSessionForCloudNeedMock).toHaveBeenCalledWith('sidepanel_preparation')
  })
})
