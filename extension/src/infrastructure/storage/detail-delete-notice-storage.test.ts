import { beforeEach, describe, expect, it, vi } from 'vitest'

const { readMock, writeMock, removeMock } = vi.hoisted(() => ({
  readMock: vi.fn(),
  writeMock: vi.fn(),
  removeMock: vi.fn()
}))

vi.mock('@/infrastructure/storage/chrome-storage-session', () => ({
  readChromeStorageSession: readMock,
  writeChromeStorageSession: writeMock,
  removeChromeStorageSession: removeMock
}))

import {
  consumeDetailDeleteSuccessNotice,
  DETAIL_DELETE_SUCCESS_NOTICE_KEY,
  DETAIL_DELETE_SUCCESS_NOTICE_TTL_MS,
  writeDetailDeleteSuccessNotice
} from '@/infrastructure/storage/detail-delete-notice-storage'

describe('detail-delete-notice-storage', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('写入标记后在有效期内消费返回 true 并立即清除', async () => {
    writeMock.mockResolvedValue(undefined)
    removeMock.mockResolvedValue(undefined)
    readMock.mockResolvedValueOnce({ at: 10_000 }).mockResolvedValueOnce(null)

    await writeDetailDeleteSuccessNotice(10_000)
    expect(writeMock).toHaveBeenCalledWith(DETAIL_DELETE_SUCCESS_NOTICE_KEY, { at: 10_000 })

    await expect(consumeDetailDeleteSuccessNotice(10_800)).resolves.toBe(true)
    expect(removeMock).toHaveBeenCalledWith(DETAIL_DELETE_SUCCESS_NOTICE_KEY)

    // 第二次消费无残留
    await expect(consumeDetailDeleteSuccessNotice(10_900)).resolves.toBe(false)
    expect(removeMock).toHaveBeenCalledTimes(1)
  })

  it('超过 TTL 的过期标记返回 false 且顺手清除', async () => {
    removeMock.mockResolvedValue(undefined)
    readMock.mockResolvedValueOnce({ at: 1_000 })

    await expect(
      consumeDetailDeleteSuccessNotice(1_000 + DETAIL_DELETE_SUCCESS_NOTICE_TTL_MS + 1)
    ).resolves.toBe(false)
    expect(removeMock).toHaveBeenCalledWith(DETAIL_DELETE_SUCCESS_NOTICE_KEY)
  })

  it('无标记时返回 false 且不触发 remove', async () => {
    readMock.mockResolvedValueOnce(null)

    await expect(consumeDetailDeleteSuccessNotice(5_000)).resolves.toBe(false)
    expect(removeMock).not.toHaveBeenCalled()
  })
})
