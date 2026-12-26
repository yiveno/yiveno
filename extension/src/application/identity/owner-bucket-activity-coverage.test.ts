/**
 * pending-purge-activity-coverage：核心资产活动探测 + 写入摘除 + 真半毁硬清。
 */

import 'fake-indexeddb/auto'

import { beforeEach, describe, expect, it, vi } from 'vitest'

import { ownerBucketHasPersistedActivityAfter } from '@/application/identity/owner-bucket-activity-after'
import {
  BookmarkNoteAnnotationSchema,
  buildBookmarkNoteAnnotationId
} from '@/core/memory/bookmark-note-annotation'
import { normalizeBookmarkNoteUrlKey } from '@/core/memory/bookmark-note-url-key'
import type { UserPreferenceRecord } from '@/core/preferences/user-preference'
import { PENDING_VAULT_PURGE_STORAGE_KEY } from '@/infrastructure/identity/pending-vault-purge-storage'
import { bookmarkNoteAnnotationRepository } from '@/infrastructure/indexeddb/bookmark-note-annotation-repository'
import {
  initializeMemoryDatabase,
  resetMemoryDatabaseInitializationForTests
} from '@/infrastructure/indexeddb/memory-db'
import { userPreferencesRepository } from '@/infrastructure/indexeddb/user-preferences-repository'

const { purgeOwnerLocalDataMock, getAccountBindingMock, enqueueAccountSessionMutationMock } =
  vi.hoisted(() => ({
    purgeOwnerLocalDataMock: vi.fn(async () => ({ clearedItemCount: 0 })),
    getAccountBindingMock: vi.fn(async () => null),
    enqueueAccountSessionMutationMock: vi.fn((task: () => Promise<unknown>) => task())
  }))

vi.mock('@/application/identity/purge-owner-local-data', () => ({
  purgeOwnerLocalData: purgeOwnerLocalDataMock
}))

vi.mock('@/infrastructure/identity/local-profile-service', () => ({
  getAccountBinding: getAccountBindingMock
}))

vi.mock('@/infrastructure/auth/account-session-mutation-queue', () => ({
  enqueueAccountSessionMutation: enqueueAccountSessionMutationMock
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
const setAt = '2026-12-01T00:00:00.000Z'
const afterSetAt = '2026-12-10T12:00:00.000Z'
const beforeSetAt = '2026-11-01T00:00:00.000Z'
const prefId = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'

type StorageMap = Record<string, unknown>

function createChromeStorageMock(initial: StorageMap = {}) {
  const store: StorageMap = { ...initial }
  return {
    storage: {
      local: {
        get: vi.fn(async (keys: string | string[] | Record<string, unknown>) => {
          if (typeof keys === 'string') {
            return { [keys]: store[keys] }
          }
          if (Array.isArray(keys)) {
            return Object.fromEntries(keys.map(key => [key, store[key]]))
          }
          return { ...store, ...keys }
        }),
        set: vi.fn(async (items: StorageMap) => {
          Object.assign(store, items)
        }),
        remove: vi.fn(async (keys: string | string[]) => {
          for (const key of Array.isArray(keys) ? keys : [keys]) {
            delete store[key]
          }
        })
      }
    },
    _store: store
  }
}

function alivePref(
  partial: Partial<UserPreferenceRecord> & Pick<UserPreferenceRecord, 'text'>
): UserPreferenceRecord {
  return {
    id: prefId,
    ownerId: ownerA,
    kind: 'statement',
    source: 'manual',
    createdAt: afterSetAt,
    updatedAt: afterSetAt,
    ...partial
  }
}

function seedPendingWithSetAt(chromeMock: ReturnType<typeof createChromeStorageMock>): void {
  chromeMock._store[PENDING_VAULT_PURGE_STORAGE_KEY] = {
    ownerIds: [ownerA],
    clearGlobalPrivacyCaches: false,
    setAt
  }
}

async function waitPendingCleared(
  chromeMock: ReturnType<typeof createChromeStorageMock>
): Promise<void> {
  await vi.waitFor(() => {
    expect(chromeMock._store[PENDING_VAULT_PURGE_STORAGE_KEY]).toBeUndefined()
  })
}

describe('owner-bucket activity coverage', () => {
  let chromeMock: ReturnType<typeof createChromeStorageMock>

  beforeEach(async () => {
    resetMemoryDatabaseInitializationForTests()
    chromeMock = createChromeStorageMock()
    vi.stubGlobal('chrome', chromeMock)
    for (const database of await indexedDB.databases()) {
      if (database.name) {
        indexedDB.deleteDatabase(database.name)
      }
    }
    await initializeMemoryDatabase()
    purgeOwnerLocalDataMock.mockClear()
    getAccountBindingMock.mockClear()
    getAccountBindingMock.mockResolvedValue(null)
    enqueueAccountSessionMutationMock.mockClear()
    enqueueAccountSessionMutationMock.mockImplementation((task: () => Promise<unknown>) => task())
  })

  it('脏标后仅 bookmark_note_annotations 新写 → 活动探测 true（无 memory_items）', async () => {
    const url = 'https://example.com/pending-purge-annotation'
    const { urlKey } = normalizeBookmarkNoteUrlKey(url)
    await bookmarkNoteAnnotationRepository.put(
      BookmarkNoteAnnotationSchema.parse({
        id: buildBookmarkNoteAnnotationId(ownerA, urlKey),
        ownerId: ownerA,
        urlKey,
        url,
        note: 'annotation after dirty mark',
        createdAt: afterSetAt,
        updatedAt: afterSetAt
      })
    )
    expect(await ownerBucketHasPersistedActivityAfter(ownerA, setAt)).toBe(true)
  })

  it('脏标后仅 user_preferences 新写 → 活动探测 true', async () => {
    await userPreferencesRepository.put(alivePref({ text: 'pref after dirty mark' }))
    expect(await ownerBucketHasPersistedActivityAfter(ownerA, setAt)).toBe(true)
  })

  it('脏标后无任何核心新写 → 活动探测 false', async () => {
    const url = 'https://example.com/old-annotation'
    const { urlKey } = normalizeBookmarkNoteUrlKey(url)
    await bookmarkNoteAnnotationRepository.put(
      BookmarkNoteAnnotationSchema.parse({
        id: buildBookmarkNoteAnnotationId(ownerA, urlKey),
        ownerId: ownerA,
        urlKey,
        url,
        note: 'old annotation',
        createdAt: beforeSetAt,
        updatedAt: beforeSetAt
      })
    )
    await userPreferencesRepository.put(
      alivePref({ text: 'old pref', createdAt: beforeSetAt, updatedAt: beforeSetAt })
    )
    expect(await ownerBucketHasPersistedActivityAfter(ownerA, setAt)).toBe(false)
  })

  it('bookmark_note_annotations put 成功触发 pending 差集摘除', async () => {
    seedPendingWithSetAt(chromeMock)
    const url = 'https://example.com/reconcile-annotation'
    const { urlKey } = normalizeBookmarkNoteUrlKey(url)
    await bookmarkNoteAnnotationRepository.put(
      BookmarkNoteAnnotationSchema.parse({
        id: buildBookmarkNoteAnnotationId(ownerA, urlKey),
        ownerId: ownerA,
        urlKey,
        url,
        note: 'reconcile annotation',
        createdAt: afterSetAt,
        updatedAt: afterSetAt
      })
    )
    await waitPendingCleared(chromeMock)
  })

  it('user_preferences put 成功触发 pending 差集摘除', async () => {
    seedPendingWithSetAt(chromeMock)
    await userPreferencesRepository.put(alivePref({ text: 'reconcile pref' }))
    await waitPendingCleared(chromeMock)
  })

  it('脏标后仅批注新写 → 启动补清跳过硬清并摘除 owner', async () => {
    const url = 'https://example.com/resume-skip-annotation'
    const { urlKey } = normalizeBookmarkNoteUrlKey(url)
    await bookmarkNoteAnnotationRepository.put(
      BookmarkNoteAnnotationSchema.parse({
        id: buildBookmarkNoteAnnotationId(ownerA, urlKey),
        ownerId: ownerA,
        urlKey,
        url,
        note: 'resume skip annotation',
        createdAt: afterSetAt,
        updatedAt: afterSetAt
      })
    )
    // 写入摘除可能已清脏标；再落盘带历史 setAt 的脏标，专测启动补清活动探测路径
    seedPendingWithSetAt(chromeMock)

    const result = await resumePendingVaultPurge()
    expect(result).toEqual({
      hadPending: true,
      resumedOwnerCount: 0,
      stillFailedOwnerIds: []
    })
    expect(purgeOwnerLocalDataMock).not.toHaveBeenCalled()
    expect(chromeMock._store[PENDING_VAULT_PURGE_STORAGE_KEY]).toBeUndefined()
  })

  it('脏标后仅偏好新写 → 启动补清跳过硬清并摘除 owner', async () => {
    await userPreferencesRepository.put(alivePref({ text: 'resume skip pref' }))
    seedPendingWithSetAt(chromeMock)

    const result = await resumePendingVaultPurge()
    expect(result).toEqual({
      hadPending: true,
      resumedOwnerCount: 0,
      stillFailedOwnerIds: []
    })
    expect(purgeOwnerLocalDataMock).not.toHaveBeenCalled()
    expect(chromeMock._store[PENDING_VAULT_PURGE_STORAGE_KEY]).toBeUndefined()
  })

  it('脏标后无任何新写 → 启动补清仍整桶硬清（真半毁不回退）', async () => {
    seedPendingWithSetAt(chromeMock)
    purgeOwnerLocalDataMock.mockResolvedValueOnce({ clearedItemCount: 2 })

    const result = await resumePendingVaultPurge()
    expect(result).toEqual({
      hadPending: true,
      resumedOwnerCount: 1,
      stillFailedOwnerIds: []
    })
    expect(purgeOwnerLocalDataMock).toHaveBeenCalledOnce()
    expect(purgeOwnerLocalDataMock).toHaveBeenCalledWith(ownerA, {
      clearGlobalPrivacyCaches: false
    })
    expect(chromeMock._store[PENDING_VAULT_PURGE_STORAGE_KEY]).toBeUndefined()
  })
})
