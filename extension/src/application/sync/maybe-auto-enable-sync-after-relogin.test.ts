/**
 * 重登录自动开同步门禁。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const getAccountBindingMock = vi.hoisted(() => vi.fn())
const getSyncPrefsMock = vi.hoisted(() => vi.fn())
const isProActiveFromSnapshotMock = vi.hoisted(() => vi.fn())
const getPrivacyPrefsMock = vi.hoisted(() => vi.fn())
const summarizeLoginMigrationMock = vi.hoisted(() => vi.fn())
const hasAckedCurrentPrivacyNoticeMock = vi.hoisted(() => vi.fn())

vi.mock('@/infrastructure/identity/local-profile-service', () => ({
  getAccountBinding: () => getAccountBindingMock()
}))
vi.mock('@/infrastructure/identity/sync-prefs-service', () => ({
  getSyncPrefs: () => getSyncPrefsMock()
}))
vi.mock('@/infrastructure/identity/subscription-service', () => ({
  isProActiveFromSnapshot: () => isProActiveFromSnapshotMock()
}))
vi.mock('@/infrastructure/identity/privacy-prefs-service', () => ({
  getPrivacyPrefs: () => getPrivacyPrefsMock()
}))
vi.mock('@/core/identity/privacy-prefs', () => ({
  hasAckedCurrentPrivacyNotice: (...args: unknown[]) => hasAckedCurrentPrivacyNoticeMock(...args)
}))
vi.mock('@/application/identity/login-migration', () => ({
  summarizeLoginMigration: (...args: unknown[]) => summarizeLoginMigrationMock(...args)
}))
vi.mock('@/core/identity/session-epoch', () => ({
  onSessionEpochBump: () => () => undefined
}))

import {
  maybeAutoEnableSyncAfterRelogin,
  resetAutoEnableSyncAfterReloginAttemptsForTests
} from '@/application/sync/maybe-auto-enable-sync-after-relogin'

const ACCOUNT_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'

describe('maybeAutoEnableSyncAfterRelogin', () => {
  beforeEach(() => {
    resetAutoEnableSyncAfterReloginAttemptsForTests()
    getAccountBindingMock.mockResolvedValue({ accountId: ACCOUNT_ID })
    getSyncPrefsMock.mockResolvedValue({ enabled: false })
    isProActiveFromSnapshotMock.mockResolvedValue(true)
    getPrivacyPrefsMock.mockResolvedValue({ noticeAckedVersion: 6 })
    hasAckedCurrentPrivacyNoticeMock.mockReturnValue(true)
    summarizeLoginMigrationMock.mockResolvedValue({
      pending: false,
      excerptCount: 0,
      bookmarkCount: 0,
      sourceOwnerIds: [],
      recommendedAction: 'import'
    })
  })

  afterEach(() => {
    vi.clearAllMocks()
    resetAutoEnableSyncAfterReloginAttemptsForTests()
  })

  it('登录后 Pro+隐私ack+无待迁移+本机空 → 入队 SET_SYNC_ENABLED(true)', async () => {
    const enqueue = vi.fn(async () => ({ ok: true as const }))
    const result = await maybeAutoEnableSyncAfterRelogin({
      getLocalSyncableCount: async () => 0,
      enqueueSetSyncEnabled: enqueue
    })
    expect(result).toEqual({ outcome: 'enqueued' })
    expect(enqueue).toHaveBeenCalledWith(true)
  })

  it('隐私未 ack → 跳过（不绕门禁）', async () => {
    hasAckedCurrentPrivacyNoticeMock.mockReturnValue(false)
    const enqueue = vi.fn(async () => ({ ok: true as const }))
    const result = await maybeAutoEnableSyncAfterRelogin({
      getLocalSyncableCount: async () => 0,
      enqueueSetSyncEnabled: enqueue
    })
    expect(result).toEqual({ outcome: 'skipped', reason: 'privacy_not_acked' })
    expect(enqueue).not.toHaveBeenCalled()
  })

  it('ADR-018 待迁移摘录 → 跳过', async () => {
    summarizeLoginMigrationMock.mockResolvedValue({
      pending: true,
      excerptCount: 3,
      bookmarkCount: 0,
      sourceOwnerIds: ['orphan'],
      recommendedAction: 'export'
    })
    const enqueue = vi.fn(async () => ({ ok: true as const }))
    const result = await maybeAutoEnableSyncAfterRelogin({
      getLocalSyncableCount: async () => 0,
      enqueueSetSyncEnabled: enqueue
    })
    expect(result).toEqual({ outcome: 'skipped', reason: 'migration_pending' })
    expect(enqueue).not.toHaveBeenCalled()
  })

  it('本机非空 → 跳过（禁止静默合并）', async () => {
    const enqueue = vi.fn(async () => ({ ok: true as const }))
    const result = await maybeAutoEnableSyncAfterRelogin({
      getLocalSyncableCount: async () => 4,
      enqueueSetSyncEnabled: enqueue
    })
    expect(result).toEqual({ outcome: 'skipped', reason: 'local_nonempty' })
    expect(enqueue).not.toHaveBeenCalled()
  })

  it('同会话二次评估 → already_attempted', async () => {
    const enqueue = vi.fn(async () => ({ ok: true as const }))
    await maybeAutoEnableSyncAfterRelogin({
      getLocalSyncableCount: async () => 0,
      enqueueSetSyncEnabled: enqueue
    })
    const second = await maybeAutoEnableSyncAfterRelogin({
      getLocalSyncableCount: async () => 0,
      enqueueSetSyncEnabled: enqueue
    })
    expect(second).toEqual({ outcome: 'skipped', reason: 'already_attempted' })
    expect(enqueue).toHaveBeenCalledTimes(1)
  })
})
