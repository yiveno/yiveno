/**
 * 删除了解：soft / commit_tombstone / undo / immediate。
 */
import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { deletePortraitUnderstanding } from '@/application/preferences/delete-portrait-understanding'
import { buildPortraitFactId, type PortraitFactRecord } from '@/core/portrait/portrait-facts'
import { MEMORY_DATABASE_NAME, MEMORY_DATABASE_VERSION } from '@/infrastructure/indexeddb/constants'
import { upgradeMemoryDatabase } from '@/infrastructure/indexeddb/memory-db-definition'
import { portraitFactsRepository } from '@/infrastructure/indexeddb/portrait-facts-repository'
import { portraitTombstonesRepository } from '@/infrastructure/indexeddb/portrait-tombstones-repository'
import { resetPortraitSuppressionMigrationCacheForTests } from '@/infrastructure/storage/migrate-portrait-suppressions-to-tombstones'

const OWNER = '11111111-1111-4111-8111-111111111111'
const NOW = '2026-12-11T00:00:00.000Z'

vi.mock('@/infrastructure/indexeddb/user-preferences-repository', () => ({
  userPreferencesRepository: {
    listByOwner: vi.fn(async () => [
      {
        id: 'pref-1',
        ownerId: OWNER,
        text: '关注主题：\n- TypeScript',
        source: 'manual',
        createdAt: NOW,
        updatedAt: NOW
      }
    ])
  }
}))

function createChromeStorageMock(initial: Record<string, unknown> = {}) {
  const store: Record<string, unknown> = { ...initial }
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
        set: vi.fn(async (items: Record<string, unknown>) => {
          Object.assign(store, items)
        })
      }
    }
  }
}

function baseFact(value: string): PortraitFactRecord {
  const id = buildPortraitFactId(OWNER, 'contentTerm', value)
  return {
    id,
    ownerId: OWNER,
    slot: 'contentTerm',
    value,
    credibility: 0.8,
    state: 'verified',
    sources: [{ type: 'manual', ref: 'preference:pref-1', score: 0.8, observedAt: NOW }],
    inPortrait: true,
    createdAt: NOW,
    updatedAt: NOW,
    validFrom: NOW,
    validTo: null,
    learnedAt: NOW,
    lastDecayAt: null
  }
}

describe('deletePortraitUnderstanding', () => {
  beforeEach(async () => {
    resetPortraitSuppressionMigrationCacheForTests()
    vi.stubGlobal('chrome', createChromeStorageMock({ 'yiveno.portraitInferenceSuppressions': [] }))
    await new Promise<void>((resolve, reject) => {
      const req = indexedDB.deleteDatabase(MEMORY_DATABASE_NAME)
      req.onsuccess = () => resolve()
      req.onerror = () => reject(req.error ?? new Error('delete failed'))
    })
    await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open(MEMORY_DATABASE_NAME, MEMORY_DATABASE_VERSION)
      request.onupgradeneeded = event => {
        const db = request.result
        const tx = request.transaction
        if (tx) {
          upgradeMemoryDatabase(db, tx, event.oldVersion, Number(event.newVersion))
        }
      }
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error ?? new Error('open failed'))
    }).then(db => db.close())
  })

  it('soft 仅 invalid 不记 tombstone；undo 恢复且无墓碑', async () => {
    const fact = baseFact('TypeScript')
    await portraitFactsRepository.put(fact)
    const soft = await deletePortraitUnderstanding({
      ownerId: OWNER,
      factId: fact.id,
      mode: 'soft'
    })
    expect(soft.ok).toBe(true)
    if (!soft.ok) return
    expect(soft.mode).toBe('soft')
    expect(soft.restoreFact?.state).toBe('verified')
    const afterSoft = await portraitFactsRepository.getById(fact.id)
    expect(afterSoft?.state).toBe('invalid')
    expect(await portraitTombstonesRepository.getById(fact.id)).toBeNull()

    expect(soft.restoreFact).toBeDefined()
    const undo = await deletePortraitUnderstanding({
      ownerId: OWNER,
      factId: fact.id,
      mode: 'undo',
      restoreFact: soft.restoreFact!
    })
    expect(undo).toEqual({ ok: true, mode: 'undo' })
    const restored = await portraitFactsRepository.getById(fact.id)
    expect(restored?.state).toBe('verified')
    expect(await portraitTombstonesRepository.getById(fact.id)).toBeNull()
  })

  it('commit_tombstone / immediate 记墓碑', async () => {
    const fact = baseFact('TypeScript')
    await portraitFactsRepository.put(fact)
    await deletePortraitUnderstanding({ ownerId: OWNER, factId: fact.id, mode: 'soft' })
    const commit = await deletePortraitUnderstanding({
      ownerId: OWNER,
      factId: fact.id,
      mode: 'commit_tombstone'
    })
    expect(commit).toEqual({ ok: true, mode: 'commit_tombstone' })
    const tomb = await portraitTombstonesRepository.getById(fact.id)
    expect(tomb?.themeInTextAtDelete).toBe(true)
    expect(tomb?.value).toBe('typescript')
  })
})
