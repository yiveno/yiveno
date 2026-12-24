/**
 * 图片隐私 ack 后：先 pull refs 再踢队列。
 */

import { beforeEach, describe, expect, it, vi } from 'vitest'

const kickUploadMock = vi.hoisted(() => vi.fn())
const kickDownloadMock = vi.hoisted(() => vi.fn())
const runMediaRefPullRoundMock = vi.hoisted(() => vi.fn())
const getAccountBindingMock = vi.hoisted(() => vi.fn())

vi.mock('@/application/sync/media-upload-queue', () => ({
  kickMediaUploadQueue: kickUploadMock
}))

vi.mock('@/application/sync/media-download-queue', () => ({
  kickMediaDownloadQueue: kickDownloadMock
}))

vi.mock('@/application/sync/media-byte-sync-pull', () => ({
  runMediaRefPullRound: (...args: unknown[]) => runMediaRefPullRoundMock(...args)
}))

vi.mock('@/infrastructure/identity/local-profile-service', () => ({
  getAccountBinding: (...args: unknown[]) => getAccountBindingMock(...args)
}))

import { kickMediaByteQueuesAfterImagePrivacyAck } from '@/application/sync/privacy-ack-media-kick'

describe('kickMediaByteQueuesAfterImagePrivacyAck', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    getAccountBindingMock.mockResolvedValue({ accountId: 'acct-1' })
    runMediaRefPullRoundMock.mockResolvedValue(undefined)
  })

  it('有绑定时先 pull refs 再 kick 上下行', async () => {
    kickMediaByteQueuesAfterImagePrivacyAck()
    await vi.waitFor(() => {
      expect(runMediaRefPullRoundMock).toHaveBeenCalledWith('acct-1')
      expect(kickUploadMock).toHaveBeenCalled()
      expect(kickDownloadMock).toHaveBeenCalled()
    })
    expect(runMediaRefPullRoundMock.mock.invocationCallOrder[0]).toBeLessThan(
      kickDownloadMock.mock.invocationCallOrder[0]!
    )
  })

  it('pull 抛错时仍兜底 kick，且不向外抛', async () => {
    runMediaRefPullRoundMock.mockRejectedValue(new Error('pull-fail-probe'))
    expect(() => kickMediaByteQueuesAfterImagePrivacyAck()).not.toThrow()
    await vi.waitFor(() => {
      expect(kickDownloadMock).toHaveBeenCalled()
    })
  })
})
