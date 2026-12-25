/**
 * 附注 asset：LWW 合并 + push 切片。
 */

import { beforeEach, describe, expect, it, vi } from 'vitest'

const { getByUrlKeyMock, listUpdatedAfterMock, putMock, projectMock, pushMock } = vi.hoisted(
  () => ({
    getByUrlKeyMock: vi.fn(),
    listUpdatedAfterMock: vi.fn(),
    putMock: vi.fn(),
    projectMock: vi.fn(),
    pushMock: vi.fn()
  })
)

vi.mock('@/infrastructure/indexeddb/bookmark-note-annotation-repository', () => ({
  bookmarkNoteAnnotationRepository: {
    getByUrlKey: (...args: unknown[]) => getByUrlKeyMock(...args),
    listUpdatedAfter: (...args: unknown[]) => listUpdatedAfterMock(...args),
    put: (...args: unknown[]) => putMock(...args)
  }
}))

vi.mock('@/application/memory/project-bookmark-note-annotation', () => ({
  projectAnnotationToBookmarks: (...args: unknown[]) => projectMock(...args)
}))

vi.mock('@/infrastructure/messaging/memory-sync-api-client', () => ({
  pushRemoteSyncAssets: (...args: unknown[]) => pushMock(...args)
}))

vi.mock('@/infrastructure/logging/logger', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() }
}))

import {
  BOOKMARK_NOTE_PUSH_CHUNK_SIZE,
  annotationToAssetPayload,
  mergeRemoteBookmarkNotes,
  pushAssetsWithBookmarkNoteChunks
} from '@/application/sync/bookmark-note-asset-sync'
import { buildBookmarkNoteAnnotationId } from '@/core/memory/bookmark-note-annotation'
import { FetchFailureError } from '@/infrastructure/logging/fetch-failure'

const OWNER = '33333333-3333-4333-8333-333333333333'
const URL_KEY = 'https://example.com/a'

function localRow(
  note: string,
  updatedAt: string,
  deletedAt?: string,
  opts?: { backfillPendingPush?: boolean; urlKey?: string }
) {
  const urlKey = opts?.urlKey ?? URL_KEY
  return {
    id: buildBookmarkNoteAnnotationId(OWNER, urlKey),
    ownerId: OWNER,
    urlKey,
    url: urlKey,
    note: deletedAt ? null : note,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt,
    ...(deletedAt ? { deletedAt } : {}),
    ...(opts?.backfillPendingPush === true ? { backfillPendingPush: true } : {})
  }
}

function remoteRow(
  note: string | null,
  updatedAt: string,
  deletedAt: string | null = null,
  opts?: { urlKey?: string }
) {
  const urlKey = opts?.urlKey ?? URL_KEY
  return {
    ownerId: OWNER,
    urlKey,
    url: urlKey,
    note,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt,
    deletedAt
  }
}

describe('bookmark-note-asset-sync', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    putMock.mockImplementation(async (r: unknown) => r)
    projectMock.mockResolvedValue(0)
    pushMock.mockResolvedValue({ written: { writtenPreferences: 0, writtenBookmarkNotes: 1 } })
  })

  it('本机较新 → 不落盘远端、进 toPush', async () => {
    getByUrlKeyMock.mockResolvedValue(localRow('local', '2026-04-01T00:00:00.000Z'))
    listUpdatedAfterMock.mockResolvedValue([localRow('local', '2026-04-01T00:00:00.000Z')])
    const r = await mergeRemoteBookmarkNotes({
      ownerId: OWNER,
      remoteNotes: [remoteRow('remote', '2026-02-01T00:00:00.000Z')],
      localPushSince: null
    })
    expect(putMock).not.toHaveBeenCalled()
    expect(r.toPush).toHaveLength(1)
    expect(r.appliedRemote).toBe(0)
  })

  it('相等 updatedAt → remote 胜落盘', async () => {
    const ts = '2026-03-01T00:00:00.000Z'
    getByUrlKeyMock.mockResolvedValue(localRow('local', ts))
    listUpdatedAfterMock.mockResolvedValue([localRow('local', ts)])
    const r = await mergeRemoteBookmarkNotes({
      ownerId: OWNER,
      remoteNotes: [remoteRow('remote', ts)],
      localPushSince: null
    })
    expect(putMock).toHaveBeenCalledWith(expect.objectContaining({ note: 'remote' }))
    expect(projectMock).toHaveBeenCalled()
    expect(r.appliedRemote).toBe(1)
    expect(r.toPush).toHaveLength(0)
  })

  it('远端墓碑 vs 本机存活：较新墓碑胜', async () => {
    getByUrlKeyMock.mockResolvedValue(localRow('alive', '2026-01-01T00:00:00.000Z'))
    listUpdatedAfterMock.mockResolvedValue([])
    const r = await mergeRemoteBookmarkNotes({
      ownerId: OWNER,
      remoteNotes: [remoteRow(null, '2026-02-01T00:00:00.000Z', '2026-02-01T00:00:00.000Z')],
      localPushSince: null
    })
    expect(putMock).toHaveBeenCalledWith(
      expect.objectContaining({ deletedAt: '2026-02-01T00:00:00.000Z' })
    )
    expect(r.appliedRemote).toBe(1)
  })

  it('push 切片：超过 CHUNK 分片，preference 仅首片；进度分子随片完成推进', async () => {
    const notes = Array.from({ length: BOOKMARK_NOTE_PUSH_CHUNK_SIZE + 3 }, (_, i) =>
      remoteRow(`n${i}`, '2026-01-01T00:00:00.000Z')
    )
    const preference = {
      id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
      ownerId: OWNER,
      text: 'pref',
      source: 'manual',
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
      deletedAt: null
    }
    const progressLog: Array<{ processed: number; total: number }> = []
    await pushAssetsWithBookmarkNoteChunks({
      accessToken: 'ydt_t',
      preference,
      bookmarkNotes: notes,
      onBatchProgress: p => {
        progressLog.push({ ...p })
      }
    })
    expect(pushMock).toHaveBeenCalledTimes(3)
    expect(pushMock.mock.calls[0]![1]).toEqual(
      expect.objectContaining({
        bookmarkNotes: expect.any(Array)
      })
    )
    expect((pushMock.mock.calls[0]![1] as { preference?: unknown }).preference).toBeUndefined()
    expect(pushMock.mock.calls[1]![1]).toEqual(expect.objectContaining({ preference }))
    expect((pushMock.mock.calls[0]![1] as { bookmarkNotes: unknown[] }).bookmarkNotes).toHaveLength(
      BOOKMARK_NOTE_PUSH_CHUNK_SIZE
    )
    expect(pushMock.mock.calls[2]![1]).toEqual(
      expect.objectContaining({
        bookmarkNotes: expect.any(Array)
      })
    )
    expect(progressLog).toEqual([
      { processed: BOOKMARK_NOTE_PUSH_CHUNK_SIZE, total: BOOKMARK_NOTE_PUSH_CHUNK_SIZE + 3 },
      { processed: BOOKMARK_NOTE_PUSH_CHUNK_SIZE + 3, total: BOOKMARK_NOTE_PUSH_CHUNK_SIZE + 3 }
    ])
  })

  it('push 中途失败抛错（已成功片靠 LWW 幂等）', async () => {
    const notes = Array.from({ length: BOOKMARK_NOTE_PUSH_CHUNK_SIZE + 1 }, (_, i) =>
      remoteRow(`n${i}`, '2026-01-01T00:00:00.000Z')
    )
    pushMock
      .mockResolvedValueOnce({ written: { writtenPreferences: 0, writtenBookmarkNotes: 2000 } })
      .mockRejectedValueOnce(new Error('chunk2 fail'))
    await expect(
      pushAssetsWithBookmarkNoteChunks({
        accessToken: 'ydt_t',
        bookmarkNotes: notes
      })
    ).rejects.toThrow('chunk2 fail')
    expect(pushMock).toHaveBeenCalledTimes(2)
  })

  it('P1-4：首片 400 二分失败后仍发送 preference', async () => {
    const poison = remoteRow('bad', '2026-01-01T01:00:00.000Z', null, {
      urlKey: 'https://example.com/poison'
    })
    const healthy = remoteRow('ok', '2026-01-01T02:00:00.000Z', null, {
      urlKey: 'https://example.com/ok'
    })
    const preference = {
      id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
      ownerId: OWNER,
      text: 'pref',
      source: 'manual',
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
      deletedAt: null
    }
    pushMock.mockImplementation(
      async (_t: string, payload: { bookmarkNotes?: { urlKey: string }[] }) => {
        if ((payload.bookmarkNotes ?? []).some(n => n.urlKey.includes('poison'))) {
          throw new FetchFailureError({
            failureKind: 'http',
            url: 'x',
            status: 400,
            message: 'invalid_payload'
          })
        }
        return {
          written: {
            writtenPreferences: 0,
            writtenBookmarkNotes: payload.bookmarkNotes?.length ?? 0
          }
        }
      }
    )
    await pushAssetsWithBookmarkNoteChunks({
      accessToken: 'ydt_t',
      preference,
      bookmarkNotes: [poison, healthy]
    })
    expect(
      pushMock.mock.calls.filter(c => (c[1] as { preference?: unknown }).preference != null)
    ).toHaveLength(1)
  })

  it('P1-09：确定性拒绝二分隔离；单条毒不堵健康条', async () => {
    const healthyA = remoteRow('a', '2026-01-01T01:00:00.000Z', null, {
      urlKey: 'https://example.com/a'
    })
    const poison = remoteRow('poison', '2026-01-01T02:00:00.000Z', null, {
      urlKey: 'https://example.com/poison'
    })
    const healthyB = remoteRow('b', '2026-01-01T03:00:00.000Z', null, {
      urlKey: 'https://example.com/b'
    })
    pushMock.mockImplementation(
      async (_token: string, payload: { bookmarkNotes?: typeof notes }) => {
        const batch = payload.bookmarkNotes ?? []
        if (batch.some(n => n.urlKey.includes('poison'))) {
          throw new FetchFailureError({
            failureKind: 'http',
            url: 'http://localhost/api/memory/sync/assets/push',
            status: 400,
            message: 'invalid_payload'
          })
        }
        return { written: { writtenPreferences: 0, writtenBookmarkNotes: batch.length } }
      }
    )
    const notes = [healthyA, poison, healthyB]
    const result = await pushAssetsWithBookmarkNoteChunks({
      accessToken: 'ydt_t',
      bookmarkNotes: notes
    })
    expect(result.isolated).toEqual([
      expect.objectContaining({
        key: poison.urlKey,
        kind: 'bookmark_note',
        reason: 'invalid_payload'
      })
    ])
    expect(pushMock.mock.calls.length).toBeGreaterThanOrEqual(3)
  })

  it('P1-5：第二片前 generation 失效 → 停推、不发后续请求', async () => {
    const notes = Array.from({ length: BOOKMARK_NOTE_PUSH_CHUNK_SIZE + 3 }, (_, i) =>
      remoteRow(`n${i}`, '2026-01-01T00:00:00.000Z')
    )
    let calls = 0
    await expect(
      pushAssetsWithBookmarkNoteChunks({
        accessToken: 'ydt_t',
        bookmarkNotes: notes,
        isGenerationValid: async () => {
          calls += 1
          return calls < 2
        }
      })
    ).rejects.toMatchObject({ errorCode: 'ASSET_GENERATION_INVALIDATED' })
    expect(pushMock).toHaveBeenCalledTimes(1)
  })

  it('P1-5：merge 批量写中 generation 失效 → 停写盘', async () => {
    getByUrlKeyMock.mockResolvedValue(null)
    listUpdatedAfterMock.mockResolvedValue([])
    let calls = 0
    await expect(
      mergeRemoteBookmarkNotes({
        ownerId: OWNER,
        remoteNotes: [
          remoteRow('a', '2026-01-01T00:00:00.000Z'),
          remoteRow('b', '2026-01-02T00:00:00.000Z')
        ].map((row, i) => ({ ...row, urlKey: `https://example.com/${i}` })),
        localPushSince: null,
        isGenerationValid: async () => {
          calls += 1
          return calls < 2
        }
      })
    ).rejects.toMatchObject({ errorCode: 'ASSET_GENERATION_INVALIDATED' })
    expect(putMock).toHaveBeenCalledTimes(1)
  })

  it('annotationToAssetPayload 不含 backfillPendingPush 键', () => {
    const payload = annotationToAssetPayload(
      localRow('n', '2026-01-01T00:00:00.000Z', undefined, { backfillPendingPush: true })
    )
    expect(Object.prototype.hasOwnProperty.call(payload, 'backfillPendingPush')).toBe(false)
    expect(payload).toEqual(
      expect.objectContaining({
        ownerId: OWNER,
        urlKey: URL_KEY,
        note: 'n'
      })
    )
  })

  describe('全量 remoteNotes LWW 过滤（真 merge，禁硬编码 toPush）', () => {
    it('已同步相等行不进 toPush', async () => {
      const ts = '2026-03-01T00:00:00.000Z'
      const local = localRow('same', ts)
      getByUrlKeyMock.mockResolvedValue(local)
      listUpdatedAfterMock.mockResolvedValue([local])
      const r = await mergeRemoteBookmarkNotes({
        ownerId: OWNER,
        remoteNotes: [remoteRow('same', ts)],
        localPushSince: null
      })
      expect(r.toPush).toHaveLength(0)
      expect(r.appliedRemote).toBe(1)
    })

    it('云端较新行胜出、本机被替换、不进 toPush', async () => {
      const local = localRow('old', '2026-01-01T00:00:00.000Z', undefined, {
        backfillPendingPush: true
      })
      getByUrlKeyMock.mockResolvedValue(local)
      // remote 胜落后本机 list 反映替换后的行；此处模拟 list 已无待推旧行
      listUpdatedAfterMock.mockResolvedValue([localRow('cloud-newer', '2026-04-01T00:00:00.000Z')])
      const r = await mergeRemoteBookmarkNotes({
        ownerId: OWNER,
        remoteNotes: [remoteRow('cloud-newer', '2026-04-01T00:00:00.000Z')],
        localPushSince: null
      })
      expect(putMock).toHaveBeenCalledWith(expect.objectContaining({ note: 'cloud-newer' }))
      const written = putMock.mock.calls[0]![0] as Record<string, unknown>
      expect(Object.prototype.hasOwnProperty.call(written, 'backfillPendingPush')).toBe(false)
      expect(r.toPush).toHaveLength(0)
      expect(r.appliedRemote).toBe(1)
    })

    it('云端墓碑较新不被旧标记行复活', async () => {
      const local = localRow('alive', '2026-01-01T00:00:00.000Z', undefined, {
        backfillPendingPush: true
      })
      getByUrlKeyMock.mockResolvedValue(local)
      listUpdatedAfterMock.mockResolvedValue([])
      const r = await mergeRemoteBookmarkNotes({
        ownerId: OWNER,
        remoteNotes: [remoteRow(null, '2026-02-01T00:00:00.000Z', '2026-02-01T00:00:00.000Z')],
        localPushSince: null
      })
      expect(putMock).toHaveBeenCalledWith(
        expect.objectContaining({ deletedAt: '2026-02-01T00:00:00.000Z' })
      )
      expect(r.toPush).toHaveLength(0)
      expect(r.appliedRemote).toBe(1)
    })

    it('仅本机标记行进 toPush；本机较新行进 toPush', async () => {
      const localOnly = localRow('solo', '2026-02-01T00:00:00.000Z', undefined, {
        backfillPendingPush: true,
        urlKey: 'https://example.com/solo'
      })
      const localNewer = localRow('newer', '2026-05-01T00:00:00.000Z', undefined, {
        urlKey: 'https://example.com/newer'
      })
      getByUrlKeyMock.mockImplementation(async (_owner: string, urlKey: string) => {
        if (urlKey === localNewer.urlKey) return localNewer
        return null
      })
      listUpdatedAfterMock.mockResolvedValue([localOnly, localNewer])
      const r = await mergeRemoteBookmarkNotes({
        ownerId: OWNER,
        remoteNotes: [
          {
            ...remoteRow('older-remote', '2026-01-01T00:00:00.000Z'),
            urlKey: localNewer.urlKey,
            url: localNewer.urlKey
          }
        ],
        localPushSince: null
      })
      expect(r.toPush.map(row => row.urlKey).sort()).toEqual(
        [localOnly.urlKey, localNewer.urlKey].sort()
      )
    })
  })
})
