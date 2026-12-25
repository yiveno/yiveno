/**
 * resumePendingVaultPurge：无脏标 / 全成清键 / 部分失败差集回写。
 */

import { beforeEach, describe, expect, it, vi } from 'vitest'

const {
  readPendingVaultPurgeMock,
  clearPendingVaultPurgeMock,
  writePendingVaultPurgeMock,
  removeOwnersFromPendingVaultPurgeMock,
  purgeOwnerLocalDataMock,
  getAccountBindingMock,
  ownerBucketHasPersistedActivityAfterMock,
  enqueueAccountSessionMutationMock
} = vi.hoisted(() => ({
  readPendingVaultPurgeMock: vi.fn(),
  clearPendingVaultPurgeMock: vi.fn(async () => undefined),
  writePendingVaultPurgeMock: vi.fn(async () => undefined),
  removeOwnersFromPendingVaultPurgeMock: vi.fn(async () => undefined),
  purgeOwnerLocalDataMock: vi.fn(),
  getAccountBindingMock: vi.fn(),
  ownerBucketHasPersistedActivityAfterMock: vi.fn(),
  enqueueAccountSessionMutationMock: vi.fn((task: () => Promise<unknown>) => task())
}))

vi.mock('@/infrastructure/identity/pending-vault-purge-storage', () => ({
  readPendingVaultPurge: readPendingVaultPurgeMock,
  clearPendingVaultPurge: clearPendingVaultPurgeMock,
  writePendingVaultPurge: writePendingVaultPurgeMock,
  removeOwnersFromPendingVaultPurge: removeOwnersFromPendingVaultPurgeMock
}))

vi.mock('@/infrastructure/auth/account-session-mutation-queue', () => ({
  enqueueAccountSessionMutation: enqueueAccountSessionMutationMock
}))

vi.mock('@/infrastructure/identity/local-profile-service', () => ({
  getAccountBinding: getAccountBindingMock
}))

vi.mock('@/application/identity/owner-bucket-activity-after', () => ({
  ownerBucketHasPersistedActivityAfter: ownerBucketHasPersistedActivityAfterMock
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
    getAccountBindingMock.mockResolvedValue(null)
    ownerBucketHasPersistedActivityAfterMock.mockResolvedValue(false)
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

  it('P0-2：脏标后桶内已有晚于 setAt 写入 → 跳过硬清并摘除该 owner', async () => {
    readPendingVaultPurgeMock.mockResolvedValue({
      ownerIds: [ownerA],
      clearGlobalPrivacyCaches: false,
      setAt: '2026-12-01T00:00:00.000Z'
    })
    ownerBucketHasPersistedActivityAfterMock.mockResolvedValue(true)

    const result = await resumePendingVaultPurge()

    expect(result).toEqual({
      hadPending: true,
      resumedOwnerCount: 0,
      stillFailedOwnerIds: []
    })
    expect(purgeOwnerLocalDataMock).not.toHaveBeenCalled()
    expect(removeOwnersFromPendingVaultPurgeMock).toHaveBeenCalledWith([ownerA])
    expect(clearPendingVaultPurgeMock).toHaveBeenCalledOnce()
  })

  it('P0-2：真半毁且无新写 → 仍补清', async () => {
    readPendingVaultPurgeMock.mockResolvedValue({
      ownerIds: [ownerA],
      clearGlobalPrivacyCaches: true,
      setAt: '2026-12-01T00:00:00.000Z'
    })
    ownerBucketHasPersistedActivityAfterMock.mockResolvedValue(false)
    purgeOwnerLocalDataMock.mockResolvedValue({ clearedItemCount: 2 })

    const result = await resumePendingVaultPurge()

    expect(result).toEqual({
      hadPending: true,
      resumedOwnerCount: 1,
      stillFailedOwnerIds: []
    })
    expect(purgeOwnerLocalDataMock).toHaveBeenCalledOnce()
    expect(removeOwnersFromPendingVaultPurgeMock).not.toHaveBeenCalled()
    expect(clearPendingVaultPurgeMock).toHaveBeenCalledOnce()
  })

  it('P0-2：owner 为当前已登录 accountId → 跳过硬清并摘除', async () => {
    readPendingVaultPurgeMock.mockResolvedValue({
      ownerIds: [ownerA],
      clearGlobalPrivacyCaches: false,
      setAt: '2026-12-01T00:00:00.000Z'
    })
    getAccountBindingMock.mockResolvedValue({
      accountId: ownerA,
      boundAt: '2026-12-10T00:00:00.000Z'
    })

    const result = await resumePendingVaultPurge()

    expect(purgeOwnerLocalDataMock).not.toHaveBeenCalled()
    expect(removeOwnersFromPendingVaultPurgeMock).toHaveBeenCalledWith([ownerA])
    expect(result.resumedOwnerCount).toBe(0)
    expect(clearPendingVaultPurgeMock).toHaveBeenCalledOnce()
  })

  it('P0-2：经账号会话串行队列执行', async () => {
    readPendingVaultPurgeMock.mockResolvedValue(null)
    await resumePendingVaultPurge()
    expect(enqueueAccountSessionMutationMock).toHaveBeenCalledOnce()
  })
})
