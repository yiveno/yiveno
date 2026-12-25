/**
 * P1：盘点清扫门闸须识别 local-only 迁资产（behavior_stats / region_previews 等）。
 */
import 'fake-indexeddb/auto'

import { beforeEach, describe, expect, it, vi } from 'vitest'

const localProfileId = '11111111-1111-4111-8111-111111111111'
const accountId = '22222222-2222-4222-8222-222222222222'
const orphanId = '33333333-3333-4333-8333-333333333333'
const ORPHAN_ITEM_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'

const clearResidualProvenanceForOwnersMock = vi.hoisted(() => vi.fn(async () => undefined))
const enqueueAccountSessionMutationMock = vi.hoisted(() =>
  vi.fn(async (task: () => Promise<unknown>) => task())
)

vi.mock('@/infrastructure/auth/account-session-mutation-queue', () => ({
  enqueueAccountSessionMutation: (task: () => Promise<unknown>) =>
    enqueueAccountSessionMutationMock(task)
}))

vi.mock('@/infrastructure/identity/local-profile-service', () => ({
  getOrCreateLocalProfile: vi.fn(async () => ({
    localProfileId,
    createdAt: '2026-01-01T00:00:00.000Z',
    schemaVersion: 1
  })),
  getAccountBinding: vi.fn(async () => ({
    accountId,
    boundAt: '2026-01-01T00:00:00.000Z'
  })),
  getCurrentOwnerId: vi.fn(async () => accountId)
}))

vi.mock('@/application/identity/orphan-owner-buckets', () => ({
  summarizeOrphanOwnerBuckets: vi.fn(async () => ({
    orphanBucketCount: 1,
    orphanActiveCount: 0,
    orphanTotalCount: 0,
    orphanOwnerIds: [orphanId]
  }))
}))

vi.mock('@/infrastructure/identity/residual-provenance-service', () => ({
  getResidualProvenanceMap: vi.fn(async () => ({})),
  clearAllResidualProvenance: vi.fn(async () => undefined),
  clearResidualProvenanceForOwners: clearResidualProvenanceForOwnersMock,
  clearSignOutRemapMarker: vi.fn(async () => undefined),
  getSignOutRemapMarker: vi.fn(async () => null)
}))

vi.mock('@/infrastructure/storage/memory-vault-revision-storage', () => ({
  bumpMemoryVaultRevision: vi.fn(async () => undefined)
}))

vi.mock('@/application/capture/import-chrome-bookmarks-service', () => ({
  resetChromeBookmarkImportAfterLocalClear: vi.fn(async () => undefined)
}))

vi.mock('@/application/memory/ensure-bookmark-note-annotation-backfill', () => ({
  ensureBookmarkNoteAnnotationBackfill: vi.fn(async () => ({ written: 0, skipped: 0 }))
}))

vi.mock('@/application/memory/note-timeline-service', () => ({
  ensureNoteEntriesBackfill: vi.fn(async () => ({ written: 0, skipped: 0 }))
}))

vi.mock('@/application/memory/bookmark-sync-alignment-cache', () => ({
  invalidateBookmarkSyncAlignmentCache: vi.fn()
}))

vi.mock('@/infrastructure/identity/sync-prefs-service', () => ({
  patchSyncPrefs: vi.fn(async () => undefined),
  getSyncPrefs: vi.fn(async () => ({ chromeBookmarkSyncEnabled: false }))
}))

import {
  resetPhantomResidualSweepForTests,
  summarizeLoginMigrationForCurrentBinding
} from '@/application/identity/login-migration'
import { LOCAL_PROFILE_STORAGE_KEY } from '@/core/identity/local-profile'
import {
  initializeMemoryDatabase,
  resetMemoryDatabaseInitializationForTests
} from '@/infrastructure/indexeddb/memory-db'
import { behaviorStatsRepository } from '@/infrastructure/indexeddb/behavior-stats-repository'
import { regionPreviewRepository } from '@/infrastructure/indexeddb/region-preview-repository'
function createChromeStorageMock(initial: Record<string, unknown> = {}) {
  const store: Record<string, unknown> = { ...initial }
  return {
    storage: {
      local: {
        get: vi.fn(async (keys: string | string[] | Record<string, unknown>) => {
          if (typeof keys === 'string') return { [keys]: store[keys] }
          if (Array.isArray(keys)) return Object.fromEntries(keys.map(k => [k, store[k]]))
          return { ...store, ...keys }
        }),
        set: vi.fn(async (items: Record<string, unknown>) => {
          Object.assign(store, items)
        }),
        remove: vi.fn(async (keys: string | string[]) => {
          for (const key of Array.isArray(keys) ? keys : [keys]) delete store[key]
        })
      }
    }
  }
}

describe('P1 sweepPhantomResidualTriggers · local-only 迁资产门闸', () => {
  beforeEach(async () => {
    resetPhantomResidualSweepForTests()
    resetMemoryDatabaseInitializationForTests()
    clearResidualProvenanceForOwnersMock.mockClear()
    enqueueAccountSessionMutationMock.mockClear()
    vi.stubGlobal(
      'chrome',
      createChromeStorageMock({
        [LOCAL_PROFILE_STORAGE_KEY]: {
          localProfileId,
          createdAt: '2026-01-01T00:00:00.000Z',
          schemaVersion: 1
        }
      })
    )
    for (const database of await indexedDB.databases()) {
      if (database.name) indexedDB.deleteDatabase(database.name)
    }
    await initializeMemoryDatabase()
  })

  it('孤儿桶仅剩 behavior_stats：不硬清、经串行队列盘点、门闸 pending', async () => {
    await behaviorStatsRepository.upsert({
      ownerId: orphanId,
      url: 'https://example.com/a',
      visitCount: 3,
      lastVisitTime: Date.UTC(2026, 0, 1),
      totalDwellMs: 0
    })
    expect((await behaviorStatsRepository.listByOwner(orphanId)).length).toBe(1)

    const summary = await summarizeLoginMigrationForCurrentBinding()

    expect(enqueueAccountSessionMutationMock).toHaveBeenCalled()
    expect(summary.pending).toBe(true)
    expect(summary.sourceOwnerIds).toContain(orphanId)
    expect((await behaviorStatsRepository.listByOwner(orphanId)).length).toBe(1)
    expect(clearResidualProvenanceForOwnersMock).not.toHaveBeenCalled()
  })

  it('孤儿桶仅剩 region_previews：不硬清', async () => {
    const bytes = new ArrayBuffer(8)
    await regionPreviewRepository.put({
      id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
      ownerId: orphanId,
      memoryItemId: ORPHAN_ITEM_ID,
      mimeType: 'image/jpeg',
      byteSize: 8,
      width: 4,
      height: 4,
      capturedAt: '2026-01-01T00:00:00.000Z',
      rectCss: { x: 0, y: 0, width: 1, height: 1 },
      viewport: { width: 100, height: 100 },
      devicePixelRatio: 1,
      bytes
    })

    expect(await regionPreviewRepository.countByOwner(orphanId)).toBe(1)

    const summary = await summarizeLoginMigrationForCurrentBinding()
    expect(summary.pending).toBe(true)
    expect(summary.sourceOwnerIds).toContain(orphanId)
    expect(await regionPreviewRepository.countByOwner(orphanId)).toBe(1)
  })
})
