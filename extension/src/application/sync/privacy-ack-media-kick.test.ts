/**
 * 图片隐私 ack 后踢队列：与 ack 持久化解耦。
 */

import { describe, expect, it, vi } from 'vitest'

const kickUploadMock = vi.hoisted(() => vi.fn())
const kickDownloadMock = vi.hoisted(() => vi.fn())

vi.mock('@/application/sync/media-upload-queue', () => ({
  kickMediaUploadQueue: kickUploadMock
}))

vi.mock('@/application/sync/media-download-queue', () => ({
  kickMediaDownloadQueue: kickDownloadMock
}))

import { kickMediaByteQueuesAfterImagePrivacyAck } from '@/application/sync/privacy-ack-media-kick'

describe('kickMediaByteQueuesAfterImagePrivacyAck', () => {
  it('kick 抛错时不向外抛（由 handler 在 ack 成功后调用）', () => {
    kickUploadMock.mockImplementation(() => {
      throw new Error('kick-fail-probe')
    })
    kickDownloadMock.mockClear()
    expect(() => kickMediaByteQueuesAfterImagePrivacyAck()).not.toThrow()
  })
})
