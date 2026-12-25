/**
 * 偏好 asset：ack gate / 四象限 / 并集超限 / 增量 LWW / 代际守卫 / 相等 remote 胜。
 */

import { beforeEach, describe, expect, it, vi } from 'vitest'

const {
  getPrivacyPrefsMock,
  getSyncPrefsMock,
  patchSyncPrefsMock,
  pullMock,
  pushMock,
  getForSyncMock,
  listByOwnerMock,
  putMock,
  hardDeleteMock,
  mergeNotesMock,
  pushChunksMock,
  backfillMock,
  listAllByOwnerIdMock,
  hasBackfillPendingPushMock,
  noteListByOwnerMock,
  notePutMock,
  noteTimelineBackfillMock,
  noteEntryListByOwnerMock,
  noteEntryPutMock,
  noteEntryHasPendingMock,
  mergeEntriesMock
} = vi.hoisted(() => ({
  getPrivacyPrefsMock: vi.fn(),
  getSyncPrefsMock: vi.fn(),
  patchSyncPrefsMock: vi.fn(),
  pullMock: vi.fn(),
  pushMock: vi.fn(),
  getForSyncMock: vi.fn(),
  listByOwnerMock: vi.fn(),
  putMock: vi.fn(),
  hardDeleteMock: vi.fn(),
  mergeNotesMock: vi.fn(),
  pushChunksMock: vi.fn(),
  backfillMock: vi.fn(),
  listAllByOwnerIdMock: vi.fn(),
  hasBackfillPendingPushMock: vi.fn(),
  noteListByOwnerMock: vi.fn(),
  notePutMock: vi.fn(),
  noteTimelineBackfillMock: vi.fn(async (_ownerIds: readonly string[]) => ({
    written: 0,
    skipped: 0
  })),
  noteEntryListByOwnerMock: vi.fn(
    async (_ownerId: string, _opts?: { includeDeleted?: boolean }) => []
  ),
  noteEntryPutMock: vi.fn(async (row: unknown) => row),
  noteEntryHasPendingMock: vi.fn(async (_ownerId: string) => false),
  mergeEntriesMock: vi.fn(async (_input?: unknown) => ({
    appliedRemote: 0,
    toPush: [],
    maxUpdatedAt: null
  }))
}))

vi.mock('@/infrastructure/identity/privacy-prefs-service', () => ({
  getPrivacyPrefs: (...args: unknown[]) => getPrivacyPrefsMock(...args)
}))

vi.mock('@/infrastructure/identity/sync-prefs-service', () => ({
  getSyncPrefs: (...args: unknown[]) => getSyncPrefsMock(...args),
  patchSyncPrefs: (...args: unknown[]) => patchSyncPrefsMock(...args)
}))

vi.mock('@/infrastructure/identity/local-profile-service', () => ({
  getOrCreateLocalProfile: vi.fn(async () => ({
    localProfileId: '33333333-3333-4333-8333-333333333333',
    createdAt: '2026-01-01T00:00:00.000Z',
    schemaVersion: 1
  }))
}))

vi.mock('@/application/memory/ensure-bookmark-note-annotation-backfill', () => ({
  ensureBookmarkNoteAnnotationBackfill: (...args: unknown[]) => backfillMock(...args)
}))

vi.mock('@/application/memory/note-timeline-service', () => ({
  ensureNoteEntriesBackfill: (
    ownerIds: readonly string[]
  ): Promise<{ written: number; skipped: number }> => noteTimelineBackfillMock(ownerIds)
}))

vi.mock('@/application/sync/note-entry-asset-sync', () => ({
  noteEntryToAssetPayload: (row: { id: string }) => row,
  mergeRemoteNoteEntries: (
    ...args: Parameters<typeof mergeEntriesMock>
  ): ReturnType<typeof mergeEntriesMock> => mergeEntriesMock(...args),
  synthesizeLegacyProjectionsAfterPull: vi.fn(async () => 0)
}))

vi.mock('@/infrastructure/indexeddb/note-entry-repository', () => ({
  noteEntryRepository: {
    listByOwner: (
      ...args: Parameters<typeof noteEntryListByOwnerMock>
    ): ReturnType<typeof noteEntryListByOwnerMock> => noteEntryListByOwnerMock(...args),
    put: (...args: Parameters<typeof noteEntryPutMock>): ReturnType<typeof noteEntryPutMock> =>
      noteEntryPutMock(...args),
    hasBackfillPendingPush: (
      ...args: Parameters<typeof noteEntryHasPendingMock>
    ): ReturnType<typeof noteEntryHasPendingMock> => noteEntryHasPendingMock(...args)
  }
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

vi.mock('@/application/sync/bookmark-note-asset-sync', () => ({
  annotationToAssetPayload: (row: { urlKey: string }) => row,
  mergeRemoteBookmarkNotes: (...args: unknown[]) => mergeNotesMock(...args),
  pushAssetsWithBookmarkNoteChunks: (...args: unknown[]) => pushChunksMock(...args),
  BOOKMARK_NOTE_PUSH_CHUNK_SIZE: 2000
}))

vi.mock('@/infrastructure/indexeddb/bookmark-note-annotation-repository', () => ({
  backfillBookmarkNoteAnnotationsFromBookmarks: (...args: unknown[]) => backfillMock(...args),
  bookmarkNoteAnnotationRepository: {
    hasBackfillPendingPush: (...args: unknown[]) => hasBackfillPendingPushMock(...args),
    listByOwner: (...args: unknown[]) => noteListByOwnerMock(...args),
    put: (...args: unknown[]) => notePutMock(...args)
  }
}))

vi.mock('@/infrastructure/indexeddb/memory-item-repository', () => ({
  memoryItemRepository: {
    listAllByOwnerId: (...args: unknown[]) => listAllByOwnerIdMock(...args)
  }
}))

import {
  alignPreferenceAssets,
  runIncrementalPreferenceAssetSync
} from '@/application/sync/preference-asset-sync'
import { PRIVACY_NOTICE_VERSION } from '@/core/identity/privacy-prefs'
import { USER_PREFERENCE_TEXT_MAX } from '@/core/preferences/user-preference'

const OWNER = '33333333-3333-4333-8333-333333333333'
const ID = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc'
const TOKEN = 'ydt_test'
const alwaysValid = async () => true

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

function localTomb(updatedAt: string) {
  return {
    id: ID,
    ownerId: OWNER,
    kind: 'statement' as const,
    text: '',
    source: 'manual' as const,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt,
    deletedAt: updatedAt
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

function remoteTomb(updatedAt: string) {
  return {
    id: ID,
    ownerId: OWNER,
    text: null as string | null,
    source: 'manual',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt,
    deletedAt: updatedAt
  }
}

describe('preference-asset-sync', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    getPrivacyPrefsMock.mockResolvedValue({ noticeAckedVersion: PRIVACY_NOTICE_VERSION })
    getSyncPrefsMock.mockResolvedValue({ enabled: true })
    patchSyncPrefsMock.mockImplementation(async (p: object) => p)
    listByOwnerMock.mockResolvedValue([])
    putMock.mockImplementation(async (r: unknown) => r)
    hardDeleteMock.mockResolvedValue(undefined)
    pushMock.mockResolvedValue({ written: { writtenPreferences: 1, writtenBookmarkNotes: 0 } })
    mergeNotesMock.mockResolvedValue({
      appliedRemote: 0,
      toPush: [],
      maxUpdatedAt: null
    })
    pushChunksMock.mockImplementation(
      async (input: {
        accessToken: string
        preference?: unknown
        bookmarkNotes: unknown[]
        noteEntries?: unknown[]
      }) => {
        const entries = input.noteEntries ?? []
        if (input.preference || input.bookmarkNotes.length > 0 || entries.length > 0) {
          await pushMock(input.accessToken, {
            ...(input.preference ? { preference: input.preference } : {}),
            ...(input.bookmarkNotes.length > 0 ? { bookmarkNotes: input.bookmarkNotes } : {}),
            ...(entries.length > 0 ? { noteEntries: entries } : {})
          })
        }
        return { isolated: [] }
      }
    )
    backfillMock.mockResolvedValue({ written: 0, skipped: 0 })
    listAllByOwnerIdMock.mockResolvedValue([])
    hasBackfillPendingPushMock.mockResolvedValue(false)
    noteListByOwnerMock.mockResolvedValue([])
    notePutMock.mockImplementation(async (r: unknown) => r)
    noteTimelineBackfillMock.mockResolvedValue({ written: 0, skipped: 0 })
    noteEntryListByOwnerMock.mockResolvedValue([])
    noteEntryPutMock.mockImplementation(async (r: unknown) => r)
    noteEntryHasPendingMock.mockResolvedValue(false)
    mergeEntriesMock.mockResolvedValue({
      appliedRemote: 0,
      toPush: [],
      maxUpdatedAt: null
    })
  })

  it('未 ack → 零 pull/push', async () => {
    getPrivacyPrefsMock.mockResolvedValue({})
    const r = await alignPreferenceAssets({
      accessToken: TOKEN,
      ownerId: OWNER,
      isGenerationValid: alwaysValid
    })
    expect(r).toEqual({ ok: true, skipped: true, reason: 'privacy_not_acked' })
    expect(pullMock).not.toHaveBeenCalled()
    expect(pushMock).not.toHaveBeenCalled()
  })

  it('v6 ack 可跑 asset；v4 不行', async () => {
    getPrivacyPrefsMock.mockResolvedValue({ noticeAckedVersion: 6 })
    pullMock.mockResolvedValue({ preference: null, bookmarkNotes: [], noteEntries: [] })
    const okV6 = await runIncrementalPreferenceAssetSync({
      accessToken: TOKEN,
      ownerId: OWNER,
      isGenerationValid: alwaysValid
    })
    expect(okV6.ok).toBe(true)
    expect(okV6).not.toEqual(expect.objectContaining({ reason: 'privacy_not_acked' }))
  })

  it('旧 ack 版本不算已确认（hasAckedBaseSyncPrivacy）', async () => {
    getPrivacyPrefsMock.mockResolvedValue({ noticeAckedVersion: 4 })
    const r = await runIncrementalPreferenceAssetSync({
      accessToken: TOKEN,
      ownerId: OWNER,
      isGenerationValid: alwaysValid
    })
    expect(r.ok && r.skipped).toBe(true)
    expect(pullMock).not.toHaveBeenCalled()
  })

  it('无×无且无附注观测 → 不墙钟快进水位', async () => {
    getForSyncMock.mockResolvedValue(null)
    pullMock.mockResolvedValue({ preference: null, bookmarkNotes: [], noteEntries: [] })
    const r = await alignPreferenceAssets({
      accessToken: TOKEN,
      ownerId: OWNER,
      isGenerationValid: alwaysValid
    })
    expect(r.ok).toBe(true)
    expect(pushMock).not.toHaveBeenCalled()
    expect(patchSyncPrefsMock).not.toHaveBeenCalledWith(
      expect.objectContaining({
        assetLastPulledAt: expect.any(String)
      })
    )
  })

  it('有×无 → push 本机', async () => {
    getForSyncMock.mockResolvedValue(localAlive('local'))
    pullMock.mockResolvedValue({ preference: null, bookmarkNotes: [], noteEntries: [] })
    const r = await alignPreferenceAssets({
      accessToken: TOKEN,
      ownerId: OWNER,
      isGenerationValid: alwaysValid
    })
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
      bookmarkNotes: [],
      noteEntries: []
    })
    const r = await alignPreferenceAssets({
      accessToken: TOKEN,
      ownerId: OWNER,
      isGenerationValid: alwaysValid
    })
    expect(r.ok).toBe(true)
    expect(putMock).toHaveBeenCalled()
    expect(pushMock).not.toHaveBeenCalled()
  })

  it('有×有同文 local 较新 → push', async () => {
    getForSyncMock.mockResolvedValue(localAlive('same', '2026-04-01T00:00:00.000Z'))
    pullMock.mockResolvedValue({
      preference: remoteAlive('same', '2026-02-01T00:00:00.000Z'),
      bookmarkNotes: [],
      noteEntries: []
    })
    const r = await alignPreferenceAssets({
      accessToken: TOKEN,
      ownerId: OWNER,
      isGenerationValid: alwaysValid
    })
    expect(r.ok).toBe(true)
    expect(pushMock).toHaveBeenCalled()
  })

  it('有×有同文相等 updatedAt → remote 胜、免 push、推进水位', async () => {
    const ts = '2026-03-01T00:00:00.000Z'
    getForSyncMock.mockResolvedValue(localAlive('same', ts))
    pullMock.mockResolvedValue({
      preference: remoteAlive('same', ts),
      bookmarkNotes: [],
      noteEntries: []
    })
    const r = await alignPreferenceAssets({
      accessToken: TOKEN,
      ownerId: OWNER,
      isGenerationValid: alwaysValid
    })
    expect(r.ok).toBe(true)
    expect(pushMock).not.toHaveBeenCalled()
    expect(putMock).not.toHaveBeenCalled()
    expect(patchSyncPrefsMock).toHaveBeenCalledWith(
      expect.objectContaining({
        assetLastPulledAt: expect.any(String),
        assetLastPushedAt: expect.any(String)
      })
    )
  })

  it('有×有异文 → 先 push 再落盘', async () => {
    getForSyncMock.mockResolvedValue(localAlive('alpha'))
    pullMock.mockResolvedValue({
      preference: remoteAlive('beta'),
      bookmarkNotes: [],
      noteEntries: []
    })
    const order: string[] = []
    pushMock.mockImplementation(async () => {
      order.push('push')
      return { written: { writtenPreferences: 1, writtenBookmarkNotes: 0 } }
    })
    putMock.mockImplementation(async (r: unknown) => {
      order.push('put')
      return r
    })
    const r = await alignPreferenceAssets({
      accessToken: TOKEN,
      ownerId: OWNER,
      isGenerationValid: alwaysValid
    })
    expect(r.ok).toBe(true)
    expect(order.indexOf('push')).toBeLessThan(order.indexOf('put'))
    expect(putMock).toHaveBeenCalledWith(
      expect.objectContaining({
        text: expect.stringContaining('alpha')
      })
    )
  })

  it('异文并集 push 失败 → 本机未 put', async () => {
    getForSyncMock.mockResolvedValue(localAlive('alpha'))
    pullMock.mockResolvedValue({
      preference: remoteAlive('beta'),
      bookmarkNotes: [],
      noteEntries: []
    })
    pushMock.mockRejectedValue(new Error('push_fail'))
    const r = await alignPreferenceAssets({
      accessToken: TOKEN,
      ownerId: OWNER,
      isGenerationValid: alwaysValid
    })
    expect(r).toMatchObject({ ok: false, errorCode: 'ASSET_PUSH_FAILED' })
    expect(putMock).not.toHaveBeenCalled()
  })

  it('并集超限 → 阻断水位、记 blocked', async () => {
    getForSyncMock.mockResolvedValue(localAlive('a'.repeat(USER_PREFERENCE_TEXT_MAX - 5)))
    pullMock.mockResolvedValue({
      preference: remoteAlive('b'.repeat(20)),
      bookmarkNotes: [],
      noteEntries: []
    })
    const r = await alignPreferenceAssets({
      accessToken: TOKEN,
      ownerId: OWNER,
      isGenerationValid: alwaysValid
    })
    expect(r).toEqual({ ok: false, errorCode: 'ASSET_MERGE_BLOCKED' })
    expect(pushMock).not.toHaveBeenCalled()
    expect(patchSyncPrefsMock).toHaveBeenCalledWith({ assetPreferenceMergeBlocked: true })
    expect(patchSyncPrefsMock).not.toHaveBeenCalledWith(
      expect.objectContaining({ assetLastPulledAt: expect.any(String) })
    )
  })

  it('阻断后改短再对齐可恢复', async () => {
    getForSyncMock.mockResolvedValue(localAlive('short local'))
    pullMock.mockResolvedValue({
      preference: remoteAlive('short remote'),
      bookmarkNotes: [],
      noteEntries: []
    })
    const r = await alignPreferenceAssets({
      accessToken: TOKEN,
      ownerId: OWNER,
      isGenerationValid: alwaysValid
    })
    expect(r.ok).toBe(true)
    expect(patchSyncPrefsMock).toHaveBeenCalledWith(
      expect.objectContaining({ assetPreferenceMergeBlocked: false })
    )
  })

  describe('墓碑四分支 + 相等 remote 胜', () => {
    const older = '2026-01-01T00:00:00.000Z'
    const newer = '2026-05-01T00:00:00.000Z'
    const equal = '2026-03-01T00:00:00.000Z'

    it('local 存活 × remote 墓碑较新 → 写本机墓碑', async () => {
      getForSyncMock.mockResolvedValue(localAlive('alive', older))
      pullMock.mockResolvedValue({
        preference: remoteTomb(newer),
        bookmarkNotes: [],
        noteEntries: []
      })
      const r = await alignPreferenceAssets({
        accessToken: TOKEN,
        ownerId: OWNER,
        isGenerationValid: alwaysValid
      })
      expect(r.ok).toBe(true)
      expect(putMock).toHaveBeenCalledWith(expect.objectContaining({ deletedAt: newer }))
      expect(pushMock).not.toHaveBeenCalled()
    })

    it('local 存活 × remote 墓碑较旧 → push 本机存活', async () => {
      getForSyncMock.mockResolvedValue(localAlive('alive', newer))
      pullMock.mockResolvedValue({
        preference: remoteTomb(older),
        bookmarkNotes: [],
        noteEntries: []
      })
      const r = await alignPreferenceAssets({
        accessToken: TOKEN,
        ownerId: OWNER,
        isGenerationValid: alwaysValid
      })
      expect(r.ok).toBe(true)
      expect(pushMock).toHaveBeenCalled()
      expect(putMock).not.toHaveBeenCalled()
    })

    it('local 墓碑 × remote 存活较新 → 写本机存活', async () => {
      getForSyncMock.mockResolvedValue(localTomb(older))
      pullMock.mockResolvedValue({
        preference: remoteAlive('remote', newer),
        bookmarkNotes: [],
        noteEntries: []
      })
      const r = await alignPreferenceAssets({
        accessToken: TOKEN,
        ownerId: OWNER,
        isGenerationValid: alwaysValid
      })
      expect(r.ok).toBe(true)
      expect(putMock).toHaveBeenCalledWith(expect.objectContaining({ text: 'remote' }))
    })

    it('local 墓碑 × remote 存活较旧 → push 本机墓碑', async () => {
      getForSyncMock.mockResolvedValue(localTomb(newer))
      pullMock.mockResolvedValue({
        preference: remoteAlive('remote', older),
        bookmarkNotes: [],
        noteEntries: []
      })
      const r = await alignPreferenceAssets({
        accessToken: TOKEN,
        ownerId: OWNER,
        isGenerationValid: alwaysValid
      })
      expect(r.ok).toBe(true)
      expect(pushMock).toHaveBeenCalledWith(
        TOKEN,
        expect.objectContaining({
          preference: expect.objectContaining({ deletedAt: newer })
        })
      )
    })

    it('双墓碑相等 updatedAt → remote 胜（写本机、不 push）', async () => {
      getForSyncMock.mockResolvedValue(localTomb(equal))
      pullMock.mockResolvedValue({
        preference: remoteTomb(equal),
        bookmarkNotes: [],
        noteEntries: []
      })
      const r = await alignPreferenceAssets({
        accessToken: TOKEN,
        ownerId: OWNER,
        isGenerationValid: alwaysValid
      })
      expect(r.ok).toBe(true)
      expect(putMock).toHaveBeenCalled()
      expect(pushMock).not.toHaveBeenCalled()
    })

    it('存活×墓碑相等 updatedAt → remote 胜', async () => {
      getForSyncMock.mockResolvedValue(localAlive('alive', equal))
      pullMock.mockResolvedValue({
        preference: remoteTomb(equal),
        bookmarkNotes: [],
        noteEntries: []
      })
      const r = await alignPreferenceAssets({
        accessToken: TOKEN,
        ownerId: OWNER,
        isGenerationValid: alwaysValid
      })
      expect(r.ok).toBe(true)
      expect(putMock).toHaveBeenCalledWith(expect.objectContaining({ deletedAt: equal }))
      expect(pushMock).not.toHaveBeenCalled()
    })
  })

  it('pull 后 generation 失效 → 不写 IDB/水位', async () => {
    let valid = true
    pullMock.mockImplementation(async () => {
      valid = false
      return { preference: remoteAlive('remote'), bookmarkNotes: [], noteEntries: [] }
    })
    getForSyncMock.mockResolvedValue(null)
    const r = await alignPreferenceAssets({
      accessToken: TOKEN,
      ownerId: OWNER,
      isGenerationValid: async () => valid
    })
    expect(r).toMatchObject({ ok: false, errorCode: 'ASSET_GENERATION_INVALIDATED' })
    expect(putMock).not.toHaveBeenCalled()
    expect(patchSyncPrefsMock).not.toHaveBeenCalled()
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
      bookmarkNotes: [],
      noteEntries: []
    })
    const r = await runIncrementalPreferenceAssetSync({
      accessToken: TOKEN,
      ownerId: OWNER,
      isGenerationValid: alwaysValid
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
      bookmarkNotes: [],
      noteEntries: []
    })
    const r = await runIncrementalPreferenceAssetSync({
      accessToken: TOKEN,
      ownerId: OWNER,
      isGenerationValid: alwaysValid
    })
    expect(r.ok).toBe(true)
    expect(putMock).toHaveBeenCalled()
    expect(pushMock).not.toHaveBeenCalled()
  })

  it('增量清偏好墓碑推送不复活', async () => {
    getSyncPrefsMock.mockResolvedValue({
      enabled: true,
      assetLastPulledAt: '2026-01-01T00:00:00.000Z',
      assetLastPushedAt: '2026-01-01T00:00:00.000Z'
    })
    const tombTs = '2026-06-01T00:00:00.000Z'
    getForSyncMock.mockResolvedValue(localTomb(tombTs))
    pullMock.mockResolvedValue({
      preference: remoteAlive('should not resurrect', '2026-02-01T00:00:00.000Z'),
      bookmarkNotes: [],
      noteEntries: []
    })
    const r = await runIncrementalPreferenceAssetSync({
      accessToken: TOKEN,
      ownerId: OWNER,
      isGenerationValid: alwaysValid
    })
    expect(r.ok).toBe(true)
    expect(pushMock).toHaveBeenCalledWith(
      TOKEN,
      expect.objectContaining({
        preference: expect.objectContaining({ deletedAt: tombTs })
      })
    )
    expect(putMock).not.toHaveBeenCalled()
  })

  it('增量水位皆空 → 走首次对齐', async () => {
    getSyncPrefsMock.mockResolvedValue({ enabled: true })
    getForSyncMock.mockResolvedValue(null)
    pullMock.mockResolvedValue({ preference: null, bookmarkNotes: [], noteEntries: [] })
    const r = await runIncrementalPreferenceAssetSync({
      accessToken: TOKEN,
      ownerId: OWNER,
      isGenerationValid: alwaysValid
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
      ownerId: OWNER,
      isGenerationValid: alwaysValid
    })
    expect(r).toMatchObject({ ok: false, errorCode: 'ASSET_PULL_FAILED' })
    expect(patchSyncPrefsMock).not.toHaveBeenCalled()
  })

  it('P0-1：blocked=true 增量改走 align；超限保持 blocked、不推水位', async () => {
    const pulledAt = '2026-02-01T00:00:00.000Z'
    getSyncPrefsMock.mockResolvedValue({
      enabled: true,
      assetLastPulledAt: pulledAt,
      assetLastPushedAt: pulledAt,
      assetPreferenceMergeBlocked: true
    })
    getForSyncMock.mockResolvedValue(localAlive('a'.repeat(USER_PREFERENCE_TEXT_MAX - 5)))
    pullMock.mockResolvedValue({
      preference: remoteAlive('b'.repeat(20)),
      bookmarkNotes: [],
      noteEntries: []
    })
    const r = await runIncrementalPreferenceAssetSync({
      accessToken: TOKEN,
      ownerId: OWNER,
      isGenerationValid: alwaysValid
    })
    expect(r).toEqual({ ok: false, errorCode: 'ASSET_MERGE_BLOCKED' })
    expect(patchSyncPrefsMock).toHaveBeenCalledWith({ assetPreferenceMergeBlocked: true })
    expect(patchSyncPrefsMock).not.toHaveBeenCalledWith(
      expect.objectContaining({ assetLastPulledAt: expect.any(String) })
    )
    // align 全量 pull（无 since）
    expect(pullMock).toHaveBeenCalledWith(TOKEN)
  })

  it('增量：账号桶有 backfillPendingPush → 全量 pull、localPushSince=null、成功后清标记', async () => {
    const pushedAt = '2026-06-01T00:00:00.000Z'
    const staleUrlKey = 'https://example.com/stale-backfill'
    const noteRow = {
      id: 'note-stale-backfill',
      ownerId: OWNER,
      urlKey: staleUrlKey,
      url: staleUrlKey,
      note: 'legacy',
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-03-01T00:00:00.000Z',
      backfillPendingPush: true as const
    }
    getSyncPrefsMock.mockResolvedValue({
      enabled: true,
      assetLastPulledAt: pushedAt,
      assetLastPushedAt: pushedAt
    })
    getForSyncMock.mockResolvedValue(null)
    pullMock.mockResolvedValue({ preference: null, bookmarkNotes: [], noteEntries: [] })
    // 导出先行：本轮回填 written=0，靠持久标记驱动全量
    backfillMock.mockResolvedValue({ written: 0, skipped: 1 })
    hasBackfillPendingPushMock.mockResolvedValue(true)
    noteListByOwnerMock.mockResolvedValue([noteRow])
    mergeNotesMock.mockResolvedValue({
      appliedRemote: 0,
      toPush: [noteRow],
      maxUpdatedAt: noteRow.updatedAt
    })
    const r = await runIncrementalPreferenceAssetSync({
      accessToken: TOKEN,
      ownerId: OWNER,
      isGenerationValid: alwaysValid
    })
    expect(r.ok).toBe(true)
    expect(pullMock).toHaveBeenCalledWith(TOKEN)
    expect(mergeNotesMock).toHaveBeenCalledWith(expect.objectContaining({ localPushSince: null }))
    expect(pushMock).toHaveBeenCalledWith(
      TOKEN,
      expect.objectContaining({
        bookmarkNotes: expect.arrayContaining([expect.objectContaining({ urlKey: staleUrlKey })])
      })
    )
    expect(notePutMock).toHaveBeenCalledWith(
      expect.not.objectContaining({ backfillPendingPush: true })
    )
    const cleared = notePutMock.mock.calls[0]![0] as Record<string, unknown>
    expect(cleared.backfillPendingPush).toBeUndefined()
  })

  it('增量：标记行 push 失败 → ASSET_PUSH_FAILED、标记保留；重试全量 pull 成功后清标记', async () => {
    const pushedAt = '2026-06-01T00:00:00.000Z'
    const noteRow = {
      id: 'note-fail-push',
      ownerId: OWNER,
      urlKey: 'https://example.com/fail',
      url: 'https://example.com/fail',
      note: 'legacy',
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-03-01T00:00:00.000Z',
      backfillPendingPush: true as const
    }
    getSyncPrefsMock.mockResolvedValue({
      enabled: true,
      assetLastPulledAt: pushedAt,
      assetLastPushedAt: pushedAt
    })
    getForSyncMock.mockResolvedValue(null)
    pullMock.mockResolvedValue({ preference: null, bookmarkNotes: [], noteEntries: [] })
    hasBackfillPendingPushMock.mockResolvedValue(true)
    noteListByOwnerMock.mockResolvedValue([noteRow])
    mergeNotesMock.mockResolvedValue({
      appliedRemote: 0,
      toPush: [noteRow],
      maxUpdatedAt: noteRow.updatedAt
    })
    pushChunksMock.mockRejectedValueOnce(new Error('push down'))
    const fail = await runIncrementalPreferenceAssetSync({
      accessToken: TOKEN,
      ownerId: OWNER,
      isGenerationValid: alwaysValid
    })
    expect(fail).toMatchObject({ ok: false, errorCode: 'ASSET_PUSH_FAILED' })
    expect(notePutMock).not.toHaveBeenCalled()
    // pending 证据（count 层）：标记行 updatedAt≤水位仍计 1
    const { countPendingBookmarkNotes } = await import('@/application/sync/count-asset-pending')
    expect(
      countPendingBookmarkNotes({
        rows: [noteRow],
        assetLastPushedAt: pushedAt
      })
    ).toBeGreaterThanOrEqual(1)

    // 重试成功
    pushChunksMock.mockImplementation(
      async (input: {
        accessToken: string
        preference?: unknown
        bookmarkNotes: unknown[]
        noteEntries?: unknown[]
      }) => {
        const entries = input.noteEntries ?? []
        if (input.preference || input.bookmarkNotes.length > 0 || entries.length > 0) {
          await pushMock(input.accessToken, {
            ...(input.preference ? { preference: input.preference } : {}),
            ...(input.bookmarkNotes.length > 0 ? { bookmarkNotes: input.bookmarkNotes } : {}),
            ...(entries.length > 0 ? { noteEntries: entries } : {})
          })
        }
        return { isolated: [] }
      }
    )
    mergeNotesMock.mockResolvedValue({
      appliedRemote: 0,
      toPush: [noteRow],
      maxUpdatedAt: noteRow.updatedAt
    })
    const ok = await runIncrementalPreferenceAssetSync({
      accessToken: TOKEN,
      ownerId: OWNER,
      isGenerationValid: alwaysValid
    })
    expect(ok.ok).toBe(true)
    expect(pullMock).toHaveBeenCalledWith(TOKEN)
    expect(notePutMock).toHaveBeenCalled()
  })

  it('增量：仅 localProfile 回填 written>0、账号桶无标记 → 仍带 since、localPushSince=水位', async () => {
    const pushedAt = '2026-06-01T00:00:00.000Z'
    getSyncPrefsMock.mockResolvedValue({
      enabled: true,
      assetLastPulledAt: pushedAt,
      assetLastPushedAt: pushedAt
    })
    getForSyncMock.mockResolvedValue(null)
    pullMock.mockResolvedValue({ preference: null, bookmarkNotes: [], noteEntries: [] })
    backfillMock.mockResolvedValue({ written: 1, skipped: 0 })
    hasBackfillPendingPushMock.mockResolvedValue(false)
    mergeNotesMock.mockResolvedValue({
      appliedRemote: 0,
      toPush: [],
      maxUpdatedAt: null
    })
    const r = await runIncrementalPreferenceAssetSync({
      accessToken: TOKEN,
      ownerId: OWNER,
      isGenerationValid: alwaysValid
    })
    expect(r.ok).toBe(true)
    expect(pullMock).toHaveBeenCalledWith(TOKEN, { since: pushedAt })
    expect(mergeNotesMock).toHaveBeenCalledWith(
      expect.objectContaining({ localPushSince: pushedAt })
    )
  })

  it('align 成功清标记；偏好超限 blocked 时标记保留', async () => {
    const flagged = {
      id: 'note-align-flag',
      ownerId: OWNER,
      urlKey: 'https://example.com/align-flag',
      url: 'https://example.com/align-flag',
      note: 'n',
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-03-01T00:00:00.000Z',
      backfillPendingPush: true as const
    }
    getForSyncMock.mockResolvedValue(null)
    pullMock.mockResolvedValue({ preference: null, bookmarkNotes: [], noteEntries: [] })
    noteListByOwnerMock.mockResolvedValue([flagged])
    mergeNotesMock.mockResolvedValue({
      appliedRemote: 0,
      toPush: [flagged],
      maxUpdatedAt: flagged.updatedAt
    })
    const ok = await alignPreferenceAssets({
      accessToken: TOKEN,
      ownerId: OWNER,
      isGenerationValid: alwaysValid
    })
    expect(ok.ok).toBe(true)
    expect(notePutMock).toHaveBeenCalled()
    notePutMock.mockClear()

    // blocked：异文超限不 finalize → 不清标记
    getForSyncMock.mockResolvedValue(localAlive('a'.repeat(USER_PREFERENCE_TEXT_MAX - 5)))
    pullMock.mockResolvedValue({
      preference: remoteAlive('b'.repeat(20)),
      bookmarkNotes: [],
      noteEntries: []
    })
    mergeNotesMock.mockResolvedValue({
      appliedRemote: 0,
      toPush: [flagged],
      maxUpdatedAt: flagged.updatedAt
    })
    noteListByOwnerMock.mockResolvedValue([flagged])
    const blocked = await alignPreferenceAssets({
      accessToken: TOKEN,
      ownerId: OWNER,
      isGenerationValid: alwaysValid
    })
    expect(blocked).toEqual({ ok: false, errorCode: 'ASSET_MERGE_BLOCKED' })
    expect(notePutMock).not.toHaveBeenCalled()
  })

  it('P1-4：水位不回退；双空不快进；push since 用 pushed', async () => {
    const pulledAt = '2026-03-01T00:00:00.000Z'
    const pushedAt = '2026-02-15T00:00:00.000Z'
    getSyncPrefsMock.mockResolvedValue({
      enabled: true,
      assetLastPulledAt: pulledAt,
      assetLastPushedAt: pushedAt
    })
    getForSyncMock.mockResolvedValue(null)
    pullMock.mockResolvedValue({ preference: null, bookmarkNotes: [], noteEntries: [] })
    mergeNotesMock.mockResolvedValue({
      appliedRemote: 0,
      toPush: [],
      maxUpdatedAt: null
    })
    const r = await runIncrementalPreferenceAssetSync({
      accessToken: TOKEN,
      ownerId: OWNER,
      isGenerationValid: alwaysValid
    })
    expect(r.ok).toBe(true)
    expect(mergeNotesMock).toHaveBeenCalledWith(
      expect.objectContaining({ localPushSince: pushedAt })
    )
    // 无观测：不推进、不清 blocked
    expect(patchSyncPrefsMock).not.toHaveBeenCalledWith(
      expect.objectContaining({ assetLastPulledAt: expect.any(String) })
    )

    // 偏好停在 T1、附注观测 T2 → 水位取 max(已有, 观测)
    const t1 = '2026-01-01T00:00:00.000Z'
    const t2 = '2026-04-01T00:00:00.000Z'
    getSyncPrefsMock.mockResolvedValue({
      enabled: true,
      assetLastPulledAt: t2,
      assetLastPushedAt: t2
    })
    getForSyncMock.mockResolvedValue(localAlive('only-pref', t1))
    pullMock.mockResolvedValue({ preference: null, bookmarkNotes: [], noteEntries: [] })
    mergeNotesMock.mockResolvedValue({
      appliedRemote: 0,
      toPush: [],
      maxUpdatedAt: null
    })
    await runIncrementalPreferenceAssetSync({
      accessToken: TOKEN,
      ownerId: OWNER,
      isGenerationValid: alwaysValid
    })
    expect(patchSyncPrefsMock).toHaveBeenCalledWith(
      expect.objectContaining({
        assetLastPulledAt: expect.any(String),
        assetLastPushedAt: expect.any(String),
        assetPreferenceMergeBlocked: false
      })
    )
    const wm = patchSyncPrefsMock.mock.calls
      .map(c => c[0] as Record<string, unknown>)
      .find(p => typeof p.assetLastPulledAt === 'string')
    expect(wm?.assetLastPulledAt).toBe(t2)
  })

  it('P2-2：偏好+附注混跑 finalize 推附注并推进水位', async () => {
    getSyncPrefsMock.mockResolvedValue({
      enabled: true,
      assetLastPulledAt: '2026-01-01T00:00:00.000Z',
      assetLastPushedAt: '2026-01-01T00:00:00.000Z'
    })
    getForSyncMock.mockResolvedValue(null)
    pullMock.mockResolvedValue({ preference: null, bookmarkNotes: [], noteEntries: [] })
    const noteRow = {
      id: 'note-1',
      ownerId: OWNER,
      urlKey: 'https://example.com/n',
      url: 'https://example.com/n',
      note: 'n',
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-05-01T00:00:00.000Z'
    }
    mergeNotesMock.mockResolvedValue({
      appliedRemote: 0,
      toPush: [noteRow],
      maxUpdatedAt: '2026-05-01T00:00:00.000Z'
    })
    const r = await runIncrementalPreferenceAssetSync({
      accessToken: TOKEN,
      ownerId: OWNER,
      isGenerationValid: alwaysValid
    })
    expect(r.ok).toBe(true)
    expect(pushChunksMock).toHaveBeenCalled()
    expect(patchSyncPrefsMock).toHaveBeenCalledWith(
      expect.objectContaining({
        assetLastPulledAt: expect.any(String),
        assetPreferenceMergeBlocked: false
      })
    )
  })

  it('偏好超限 blocked + 附注 toPush/maxUpdatedAt 混跑：保持 blocked、不推水位', async () => {
    const pulledAt = '2026-02-01T00:00:00.000Z'
    const noteRow = {
      id: 'note-blocked-mix',
      ownerId: OWNER,
      urlKey: 'https://example.com/blocked-mix',
      url: 'https://example.com/blocked-mix',
      note: 'pending note',
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-05-01T00:00:00.000Z'
    }
    getSyncPrefsMock.mockResolvedValue({
      enabled: true,
      assetLastPulledAt: pulledAt,
      assetLastPushedAt: pulledAt,
      assetPreferenceMergeBlocked: true
    })
    getForSyncMock.mockResolvedValue(localAlive('a'.repeat(USER_PREFERENCE_TEXT_MAX - 5)))
    pullMock.mockResolvedValue({
      preference: remoteAlive('b'.repeat(20)),
      bookmarkNotes: [
        {
          ownerId: OWNER,
          urlKey: noteRow.urlKey,
          url: noteRow.url,
          note: 'remote',
          createdAt: noteRow.createdAt,
          updatedAt: '2026-04-01T00:00:00.000Z',
          deletedAt: null
        }
      ]
    })
    mergeNotesMock.mockResolvedValue({
      appliedRemote: 0,
      toPush: [noteRow],
      maxUpdatedAt: noteRow.updatedAt
    })
    const r = await runIncrementalPreferenceAssetSync({
      accessToken: TOKEN,
      ownerId: OWNER,
      isGenerationValid: alwaysValid
    })
    expect(r).toEqual({ ok: false, errorCode: 'ASSET_MERGE_BLOCKED' })
    expect(mergeNotesMock).toHaveBeenCalled()
    expect(patchSyncPrefsMock).toHaveBeenCalledWith({ assetPreferenceMergeBlocked: true })
    expect(patchSyncPrefsMock).not.toHaveBeenCalledWith(
      expect.objectContaining({ assetLastPulledAt: expect.any(String) })
    )
    // 偏好阻断时不 finalize 附注 → 不得误推进水位
    expect(pushChunksMock).not.toHaveBeenCalled()
  })
})
