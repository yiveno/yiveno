/**
 * resumePendingVaultPurge：无脏标 / 全成清键 / 部分失败差集回写。
 */

import { beforeEach, describe, expect, it, vi } from 'vitest'

const {
  readPendingVaultPurgeMock,
  clearPendingVaultPurgeMock,
  writePendingVaultPurgeMock,
  purgeOwnerLocalDataMock
} = vi.hoisted(() => ({
  readPendingVaultPurgeMock: vi.fn(),
  clearPendingVaultPurgeMock: vi.fn(async () => undefined),
  writePendingVaultPurgeMock: vi.fn(async () => undefined),
  purgeOwnerLocalDataMock: vi.fn()
}))

vi.mock('@/infrastructure/identity/pending-vault-purge-storage', () => ({
  readPendingVaultPurge: readPendingVaultPurgeMock,
  clearPendingVaultPurge: clearPendingVaultPurgeMock,
  writePendingVaultPurge: writePendingVaultPurgeMock
}))

vi.mock('@/application/identity/purge-owner-local-data', () => ({
  purgeOwnerLocalData: purgeOwnerLocalDataMock
}))

vi.mock('@/infrastructure/logging/flow-log', () => ({
  flowStart: () => 0,
  flowOk: vi.fn(),
  flowFail: vi.fn()
}))

vi.mock('@/infrastructure/logging/logger', () => ({
  logger: { warn: vi.fn(), info: vi.fn(), error: vi.fn() }
}))

import { resumePendingVaultPurge } from '@/application/identity/resume-pending-vault-purge'

const ownerA = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const ownerB = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'

describe('resumePendingVaultPurge', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('无脏标记 → hadPending=false，不调 purge', async () => {
    readPendingVaultPurgeMock.mockResolvedValue(null)
    const result = await resumePendingVaultPurge()
    expect(result).toEqual({
      hadPending: false,
      resumedOwnerCount: 0,
      stillFailedOwnerIds: []
    })
    expect(purgeOwnerLocalDataMock).not.toHaveBeenCalled()
    expect(clearPendingVaultPurgeMock).not.toHaveBeenCalled()
  })

  it('全部补清成功 → 清脏标记', async () => {
    readPendingVaultPurgeMock.mockResolvedValue({
      ownerIds: [ownerA, ownerB],
      clearGlobalPrivacyCaches: true,
      setAt: '2026-12-01T00:00:00.000Z'
    })
    purgeOwnerLocalDataMock.mockResolvedValue({ clearedItemCount: 0 })

    const result = await resumePendingVaultPurge()
    expect(result).toEqual({
      hadPending: true,
      resumedOwnerCount: 2,
      stillFailedOwnerIds: []
    })
    expect(purgeOwnerLocalDataMock).toHaveBeenCalledTimes(2)
    expect(clearPendingVaultPurgeMock).toHaveBeenCalledOnce()
    expect(writePendingVaultPurgeMock).not.toHaveBeenCalled()
  })

  it('部分失败 → 仅回写仍失败的 ownerIds（差集）', async () => {
    readPendingVaultPurgeMock.mockResolvedValue({
      ownerIds: [ownerA, ownerB],
      clearGlobalPrivacyCaches: false,
      setAt: '2026-12-01T00:00:00.000Z'
    })
    purgeOwnerLocalDataMock
      .mockResolvedValueOnce({ clearedItemCount: 1 })
      .mockRejectedValueOnce(new Error('purge_owner_partial_failure:page_previews'))

    const result = await resumePendingVaultPurge()
    expect(result).toEqual({
      hadPending: true,
      resumedOwnerCount: 1,
      stillFailedOwnerIds: [ownerB]
    })
    expect(writePendingVaultPurgeMock).toHaveBeenCalledWith({
      ownerIds: [ownerB],
      clearGlobalPrivacyCaches: false
    })
    expect(clearPendingVaultPurgeMock).not.toHaveBeenCalled()
  })
})
