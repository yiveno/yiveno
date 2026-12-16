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
  mergeRemoteBookmarkNotes,
  pushAssetsWithBookmarkNoteChunks
} from '@/application/sync/bookmark-note-asset-sync'
import { buildBookmarkNoteAnnotationId } from '@/core/memory/bookmark-note-annotation'

const OWNER = '33333333-3333-4333-8333-333333333333'
const URL_KEY = 'https://example.com/a'

function localRow(note: string, updatedAt: string, deletedAt?: string) {
  return {
    id: buildBookmarkNoteAnnotationId(OWNER, URL_KEY),
    ownerId: OWNER,
    urlKey: URL_KEY,
    url: URL_KEY,
    note: deletedAt ? null : note,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt,
    ...(deletedAt ? { deletedAt } : {})
  }
}

function remoteRow(note: string | null, updatedAt: string, deletedAt: string | null = null) {
  return {
    ownerId: OWNER,
    urlKey: URL_KEY,
    url: URL_KEY,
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

  it('push 切片：超过 CHUNK 分片，preference 仅首片', async () => {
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
    await pushAssetsWithBookmarkNoteChunks({
      accessToken: 'ydt_t',
      preference,
      bookmarkNotes: notes
    })
    expect(pushMock).toHaveBeenCalledTimes(2)
    expect(pushMock.mock.calls[0]![1]).toEqual(
      expect.objectContaining({
        preference,
        bookmarkNotes: expect.any(Array)
      })
    )
    expect((pushMock.mock.calls[0]![1] as { bookmarkNotes: unknown[] }).bookmarkNotes).toHaveLength(
      BOOKMARK_NOTE_PUSH_CHUNK_SIZE
    )
    expect(pushMock.mock.calls[1]![1]).toEqual(
      expect.objectContaining({
        bookmarkNotes: expect.any(Array)
      })
    )
    expect((pushMock.mock.calls[1]![1] as { preference?: unknown }).preference).toBeUndefined()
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
})
