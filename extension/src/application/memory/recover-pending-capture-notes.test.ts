import 'fake-indexeddb/auto'

import { beforeEach, describe, expect, it, vi } from 'vitest'

import { listAliveNotesForMemoryItem } from '@/application/memory/note-timeline-service'
import { recoverPendingCaptureNotes } from '@/application/memory/recover-pending-capture-notes'
import { LOCAL_PROFILE_STORAGE_KEY, type LocalProfile } from '@/core/identity/local-profile'
import {
  initializeMemoryDatabase,
  resetMemoryDatabaseInitializationForTests
} from '@/infrastructure/indexeddb/memory-db'
import { memoryItemRepository } from '@/infrastructure/indexeddb/memory-item-repository'
import {
  enqueuePendingCaptureNote,
  listPendingCaptureNotes
} from '@/infrastructure/storage/capture-note-pending-storage'

const OWNER = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const NOW = '2026-12-14T10:00:00.000Z'

const localProfile: LocalProfile = {
  localProfileId: OWNER,
  createdAt: NOW,
  schemaVersion: 1
}

type StorageMap = Record<string, unknown>

function createChromeMock() {
  const local: StorageMap = { [LOCAL_PROFILE_STORAGE_KEY]: localProfile }
  const session: StorageMap = {}
  return {
    storage: {
      local: {
        get: vi.fn(async (keys: string | string[] | Record<string, unknown>) => {
          if (typeof keys === 'string') {
            return { [keys]: local[keys] }
          }
          if (Array.isArray(keys)) {
            return Object.fromEntries(keys.map(k => [k, local[k]]))
          }
          return { ...local, ...keys }
        }),
        set: vi.fn(async (items: StorageMap) => {
          Object.assign(local, items)
        }),
        remove: vi.fn(async () => undefined)
      },
      session: {
        get: vi.fn(async (keys: string | string[] | Record<string, unknown>) => {
          if (typeof keys === 'string') {
            return { [keys]: session[keys] }
          }
          if (Array.isArray(keys)) {
            return Object.fromEntries(keys.map(k => [k, session[k]]))
          }
          return { ...session, ...keys }
        }),
        set: vi.fn(async (items: StorageMap) => {
          Object.assign(session, items)
        }),
        remove: vi.fn(async (keys: string | string[]) => {
          for (const key of Array.isArray(keys) ? keys : [keys]) {
            delete session[key]
          }
        })
      }
    }
  }
}

describe('recoverPendingCaptureNotes', () => {
  beforeEach(async () => {
    resetMemoryDatabaseInitializationForTests()
    vi.stubGlobal('chrome', createChromeMock())
    for (const database of await indexedDB.databases()) {
      if (database.name) {
        indexedDB.deleteDatabase(database.name)
      }
    }
    await initializeMemoryDatabase()
  })

  it('半写附注可恢复：pending → attach → 节点存在且待办清空', async () => {
    const created = await memoryItemRepository.createTextExcerpt({
      payload: {
        selectedText: 'half-write body',
        sourceUrl: 'https://example.com/note',
        pageTitle: 'Note'
      },
      captureEntry: 'context_menu'
    })

    await enqueuePendingCaptureNote({
      ownerId: OWNER,
      memoryItemId: created.item.id,
      note: 'recovered note',
      duplicate: false
    })
    expect((await listPendingCaptureNotes()).length).toBe(1)

    const result = await recoverPendingCaptureNotes()
    expect(result).toEqual({ attempted: 1, recovered: 1, dropped: 0 })
    expect((await listPendingCaptureNotes()).length).toBe(0)

    const notes = await listAliveNotesForMemoryItem(created.item)
    expect(notes.some(n => n.body === 'recovered note')).toBe(true)
  })
})
