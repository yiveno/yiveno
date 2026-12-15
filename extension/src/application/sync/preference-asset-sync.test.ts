/**
 * 偏好 asset：ack gate / 四象限 / 并集超限 / 增量 LWW。
 */

import { beforeEach, describe, expect, it, vi } from 'vitest'

const {
  hasAckedMock,
  getPrivacyPrefsMock,
  getSyncPrefsMock,
  patchSyncPrefsMock,
  pullMock,
  pushMock,
  getForSyncMock,
  listByOwnerMock,
  putMock,
  hardDeleteMock
} = vi.hoisted(() => ({
  hasAckedMock: vi.fn(),
  getPrivacyPrefsMock: vi.fn(),
  getSyncPrefsMock: vi.fn(),
  patchSyncPrefsMock: vi.fn(),
  pullMock: vi.fn(),
  pushMock: vi.fn(),
  getForSyncMock: vi.fn(),
  listByOwnerMock: vi.fn(),
  putMock: vi.fn(),
  hardDeleteMock: vi.fn()
}))

vi.mock('@/core/identity/privacy-prefs', () => ({
  hasAckedCurrentPrivacyNotice: (...args: unknown[]) => hasAckedMock(...args)
}))

vi.mock('@/infrastructure/identity/privacy-prefs-service', () => ({
  getPrivacyPrefs: (...args: unknown[]) => getPrivacyPrefsMock(...args)
}))

vi.mock('@/infrastructure/identity/sync-prefs-service', () => ({
  getSyncPrefs: (...args: unknown[]) => getSyncPrefsMock(...args),
  patchSyncPrefs: (...args: unknown[]) => patchSyncPrefsMock(...args)
}))

vi.mock('@/infrastructure/messaging/memory-sync-api-client', () => ({
  pullRemoteSyncAssets: (...args: unknown[]) => pullMock(...args),
  pushRemoteSyncAssets: (...args: unknown[]) => pushMock(...args)
}))

vi.mock('@/infrastructure/indexeddb/user-preferences-repository', () => ({
  userPreferencesRepository: {
    getForSync: (...args: unknown[]) => getForSyncMock(...args),
    listByOwner: (...args: unknown[]) => listByOwnerMock(...args),
    put: (...args: unknown[]) => putMock(...args),
    hardDeleteById: (...args: unknown[]) => hardDeleteMock(...args)
  }
}))

import {
  alignPreferenceAssets,
  runIncrementalPreferenceAssetSync
} from '@/application/sync/preference-asset-sync'
import { USER_PREFERENCE_TEXT_MAX } from '@/core/preferences/user-preference'

const OWNER = '33333333-3333-4333-8333-333333333333'
const ID = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc'
const TOKEN = 'ydt_test'

function localAlive(text: string, updatedAt = '2026-02-01T00:00:00.000Z') {
  return {
    id: ID,
    ownerId: OWNER,
    kind: 'statement' as const,
    text,
    source: 'manual' as const,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt
  }
}

function remoteAlive(text: string, updatedAt = '2026-03-01T00:00:00.000Z') {
  return {
    id: ID,
    ownerId: OWNER,
    text,
    source: 'manual',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt,
    deletedAt: null as string | null
  }
}

describe('preference-asset-sync', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    hasAckedMock.mockReturnValue(true)
    getPrivacyPrefsMock.mockResolvedValue({ noticeAckedVersion: 5 })
    getSyncPrefsMock.mockResolvedValue({ enabled: true })
    patchSyncPrefsMock.mockImplementation(async (p: object) => p)
    listByOwnerMock.mockResolvedValue([])
    putMock.mockImplementation(async (r: unknown) => r)
    hardDeleteMock.mockResolvedValue(undefined)
    pushMock.mockResolvedValue({ written: { writtenPreferences: 1, writtenBookmarkNotes: 0 } })
  })

  it('未 ack → 零 pull/push', async () => {
    hasAckedMock.mockReturnValue(false)
    const r = await alignPreferenceAssets({ accessToken: TOKEN, ownerId: OWNER })
    expect(r).toEqual({ ok: true, skipped: true, reason: 'privacy_not_acked' })
    expect(pullMock).not.toHaveBeenCalled()
    expect(pushMock).not.toHaveBeenCalled()
  })

  it('旧 ack 版本不算已确认（hasAcked=false）', async () => {
    hasAckedMock.mockReturnValue(false)
    const r = await runIncrementalPreferenceAssetSync({
      accessToken: TOKEN,
      ownerId: OWNER
    })
    expect(r.ok && r.skipped).toBe(true)
    expect(pullMock).not.toHaveBeenCalled()
  })

  it('无×无 → 只置水位', async () => {
    getForSyncMock.mockResolvedValue(null)
    pullMock.mockResolvedValue({ preference: null, bookmarkNotes: [] })
    const r = await alignPreferenceAssets({ accessToken: TOKEN, ownerId: OWNER })
    expect(r.ok).toBe(true)
    expect(pushMock).not.toHaveBeenCalled()
    expect(patchSyncPrefsMock).toHaveBeenCalledWith(
      expect.objectContaining({
        assetLastPulledAt: expect.any(String),
        assetLastPushedAt: expect.any(String),
        assetPreferenceMergeBlocked: false
      })
    )
  })

  it('有×无 → push 本机', async () => {
    getForSyncMock.mockResolvedValue(localAlive('local'))
    pullMock.mockResolvedValue({ preference: null, bookmarkNotes: [] })
    const r = await alignPreferenceAssets({ accessToken: TOKEN, ownerId: OWNER })
    expect(r.ok).toBe(true)
    expect(pushMock).toHaveBeenCalledWith(
      TOKEN,
      expect.objectContaining({
        preference: expect.objectContaining({ text: 'local' })
      })
    )
    const pushed = pushMock.mock.calls[0]![1] as { bookmarkNotes?: unknown }
    expect(pushed.bookmarkNotes).toBeUndefined()
  })

  it('无×有 → 写本机', async () => {
    getForSyncMock.mockResolvedValue(null)
    pullMock.mockResolvedValue({
      preference: remoteAlive('remote'),
      bookmarkNotes: []
    })
    const r = await alignPreferenceAssets({ accessToken: TOKEN, ownerId: OWNER })
    expect(r.ok).toBe(true)
    expect(putMock).toHaveBeenCalled()
    expect(pushMock).not.toHaveBeenCalled()
  })

  it('有×有同文 → 收敛较新', async () => {
    getForSyncMock.mockResolvedValue(localAlive('same', '2026-04-01T00:00:00.000Z'))
    pullMock.mockResolvedValue({
      preference: remoteAlive('same', '2026-02-01T00:00:00.000Z'),
      bookmarkNotes: []
    })
    const r = await alignPreferenceAssets({ accessToken: TOKEN, ownerId: OWNER })
    expect(r.ok).toBe(true)
    expect(pushMock).toHaveBeenCalled()
  })

  it('有×有异文 → 并集后 push', async () => {
    getForSyncMock.mockResolvedValue(localAlive('alpha'))
    pullMock.mockResolvedValue({
      preference: remoteAlive('beta'),
      bookmarkNotes: []
    })
    const r = await alignPreferenceAssets({ accessToken: TOKEN, ownerId: OWNER })
    expect(r.ok).toBe(true)
    expect(putMock).toHaveBeenCalledWith(
      expect.objectContaining({
        text: expect.stringContaining('alpha')
      })
    )
    expect(pushMock).toHaveBeenCalled()
  })

  it('并集超限 → 阻断水位、记 blocked', async () => {
    getForSyncMock.mockResolvedValue(localAlive('a'.repeat(USER_PREFERENCE_TEXT_MAX - 5)))
    pullMock.mockResolvedValue({
      preference: remoteAlive('b'.repeat(20)),
      bookmarkNotes: []
    })
    const r = await alignPreferenceAssets({ accessToken: TOKEN, ownerId: OWNER })
    expect(r).toEqual({ ok: false, errorCode: 'ASSET_MERGE_BLOCKED' })
    expect(pushMock).not.toHaveBeenCalled()
    expect(patchSyncPrefsMock).toHaveBeenCalledWith({ assetPreferenceMergeBlocked: true })
    // 不得推进水位
    expect(patchSyncPrefsMock).not.toHaveBeenCalledWith(
      expect.objectContaining({ assetLastPulledAt: expect.any(String) })
    )
  })

  it('墓碑 vs 存活 LWW（remote 墓碑较新 → 本机写墓碑）', async () => {
    getForSyncMock.mockResolvedValue(localAlive('alive', '2026-01-01T00:00:00.000Z'))
    pullMock.mockResolvedValue({
      preference: {
        ...remoteAlive('', '2026-05-01T00:00:00.000Z'),
        text: null,
        deletedAt: '2026-05-01T00:00:00.000Z'
      },
      bookmarkNotes: []
    })
    const r = await alignPreferenceAssets({ accessToken: TOKEN, ownerId: OWNER })
    expect(r.ok).toBe(true)
    expect(putMock).toHaveBeenCalledWith(
      expect.objectContaining({ deletedAt: '2026-05-01T00:00:00.000Z' })
    )
  })

  it('增量：本机新 → push', async () => {
    getSyncPrefsMock.mockResolvedValue({
      enabled: true,
      assetLastPulledAt: '2026-01-01T00:00:00.000Z',
      assetLastPushedAt: '2026-01-01T00:00:00.000Z'
    })
    getForSyncMock.mockResolvedValue(localAlive('newer', '2026-06-01T00:00:00.000Z'))
    pullMock.mockResolvedValue({
      preference: remoteAlive('older', '2026-02-01T00:00:00.000Z'),
      bookmarkNotes: []
    })
    const r = await runIncrementalPreferenceAssetSync({
      accessToken: TOKEN,
      ownerId: OWNER
    })
    expect(r.ok).toBe(true)
    expect(pushMock).toHaveBeenCalled()
  })

  it('增量：remote 新或相等 → 应用 remote', async () => {
    getSyncPrefsMock.mockResolvedValue({
      enabled: true,
      assetLastPulledAt: '2026-01-01T00:00:00.000Z',
      assetLastPushedAt: '2026-01-01T00:00:00.000Z'
    })
    getForSyncMock.mockResolvedValue(localAlive('local', '2026-02-01T00:00:00.000Z'))
    pullMock.mockResolvedValue({
      preference: remoteAlive('remote', '2026-02-01T00:00:00.000Z'),
      bookmarkNotes: []
    })
    const r = await runIncrementalPreferenceAssetSync({
      accessToken: TOKEN,
      ownerId: OWNER
    })
    expect(r.ok).toBe(true)
    expect(putMock).toHaveBeenCalled()
    expect(pushMock).not.toHaveBeenCalled()
  })

  it('增量水位皆空 → 走首次对齐', async () => {
    getSyncPrefsMock.mockResolvedValue({ enabled: true })
    getForSyncMock.mockResolvedValue(null)
    pullMock.mockResolvedValue({ preference: null, bookmarkNotes: [] })
    const r = await runIncrementalPreferenceAssetSync({
      accessToken: TOKEN,
      ownerId: OWNER
    })
    expect(r.ok).toBe(true)
    expect(pullMock).toHaveBeenCalled()
  })

  it('pull 失败不推进水位', async () => {
    getSyncPrefsMock.mockResolvedValue({
      enabled: true,
      assetLastPulledAt: '2026-01-01T00:00:00.000Z',
      assetLastPushedAt: '2026-01-01T00:00:00.000Z'
    })
    pullMock.mockRejectedValue(new Error('network'))
    const r = await runIncrementalPreferenceAssetSync({
      accessToken: TOKEN,
      ownerId: OWNER
    })
    expect(r).toMatchObject({ ok: false, errorCode: 'ASSET_PULL_FAILED' })
    expect(patchSyncPrefsMock).not.toHaveBeenCalled()
  })
})
