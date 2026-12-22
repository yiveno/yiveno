/**
 * purgeDeviceLocalVault：清账号桶 + localProfile + 孤儿；不触 Chrome 书签 / 云端删除。
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

const {
  getAccountBindingMock,
  getOrCreateLocalProfileMock,
  summarizeOrphanOwnerBucketsMock,
  purgeOwnerLocalDataMock
} = vi.hoisted(() => ({
  getAccountBindingMock: vi.fn(),
  getOrCreateLocalProfileMock: vi.fn(),
  summarizeOrphanOwnerBucketsMock: vi.fn(),
  purgeOwnerLocalDataMock: vi.fn()
}))

vi.mock('@/infrastructure/identity/local-profile-service', () => ({
  getAccountBinding: getAccountBindingMock,
  getOrCreateLocalProfile: getOrCreateLocalProfileMock
}))

vi.mock('@/application/identity/orphan-owner-buckets', () => ({
  summarizeOrphanOwnerBuckets: summarizeOrphanOwnerBucketsMock
}))

vi.mock('@/application/identity/purge-owner-local-data', () => ({
  purgeOwnerLocalData: purgeOwnerLocalDataMock
}))

vi.mock('@/infrastructure/identity/pending-vault-purge-storage', () => ({
  writePendingVaultPurge: vi.fn(async () => undefined),
  clearPendingVaultPurge: vi.fn(async () => undefined),
  readPendingVaultPurge: vi.fn(async () => null)
}))

vi.mock('@/infrastructure/logging/flow-log', () => ({
  flowStart: () => 0,
  flowOk: vi.fn(),
  flowFail: vi.fn()
}))

vi.mock('@/infrastructure/logging/logger', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() }
}))

import { purgeDeviceLocalVault } from '@/application/identity/purge-device-local-vault'

describe('purgeDeviceLocalVault', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    getOrCreateLocalProfileMock.mockResolvedValue({
      localProfileId: 'local-1',
      createdAt: '2026-01-01T00:00:00.000Z',
      schemaVersion: 1
    })
    summarizeOrphanOwnerBucketsMock.mockResolvedValue({
      orphanBucketCount: 0,
      orphanActiveCount: 0,
      orphanTotalCount: 0,
      orphanOwnerIds: []
    })
    purgeOwnerLocalDataMock.mockResolvedValue({ clearedItemCount: 1 })
  })

  it('未登录：只清 localProfile', async () => {
    getAccountBindingMock.mockResolvedValue(null)
    const result = await purgeDeviceLocalVault()
    expect(result.purgedOwnerIds).toEqual(['local-1'])
    expect(purgeOwnerLocalDataMock).toHaveBeenCalledWith('local-1', {
      clearGlobalPrivacyCaches: true
    })
  })

  it('已登录：清账号桶 + localProfile + 孤儿；全局隐私缓存只清一次', async () => {
    getAccountBindingMock.mockResolvedValue({
      accountId: 'acc-1',
      boundAt: '2026-01-01T00:00:00.000Z'
    })
    summarizeOrphanOwnerBucketsMock.mockResolvedValue({
      orphanBucketCount: 1,
      orphanActiveCount: 2,
      orphanTotalCount: 2,
      orphanOwnerIds: ['orphan-1']
    })
    purgeOwnerLocalDataMock.mockResolvedValue({ clearedItemCount: 3 })

    const result = await purgeDeviceLocalVault()
    // 顺序不变量：accountId → localProfileId → 孤儿
    expect(result.purgedOwnerIds).toEqual(['acc-1', 'local-1', 'orphan-1'])
    expect(result.clearedItemCount).toBe(9)
    expect(purgeOwnerLocalDataMock).toHaveBeenCalledTimes(3)
    expect(purgeOwnerLocalDataMock.mock.calls[0]?.[0]).toBe('acc-1')
    expect(purgeOwnerLocalDataMock.mock.calls[1]?.[0]).toBe('local-1')
    expect(purgeOwnerLocalDataMock.mock.calls[2]?.[0]).toBe('orphan-1')
    // 仅首个 owner 清全局隐私缓存
    expect(purgeOwnerLocalDataMock.mock.calls[0]?.[1]).toEqual({
      clearGlobalPrivacyCaches: true
    })
    expect(purgeOwnerLocalDataMock.mock.calls[1]?.[1]).toEqual({
      clearGlobalPrivacyCaches: false
    })
    expect(purgeOwnerLocalDataMock.mock.calls[2]?.[1]).toEqual({
      clearGlobalPrivacyCaches: false
    })
  })
})
