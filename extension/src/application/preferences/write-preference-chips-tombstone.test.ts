/**
 * 自动提炼写芯片尊重 tombstone：删后不再生；文本新增可复活；清除全部后不整批再生。
 */
import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { clearAllPortraitUnderstanding } from '@/application/preferences/clear-all-portrait-understanding'
import { deletePortraitUnderstanding } from '@/application/preferences/delete-portrait-understanding'
import { writePreferenceChips } from '@/application/preferences/write-preference-chips'
import { buildPortraitFactId, type PortraitFactRecord } from '@/core/portrait/portrait-facts'
import { MEMORY_DATABASE_NAME, MEMORY_DATABASE_VERSION } from '@/infrastructure/indexeddb/constants'
import { upgradeMemoryDatabase } from '@/infrastructure/indexeddb/memory-db-definition'
import { portraitFactsRepository } from '@/infrastructure/indexeddb/portrait-facts-repository'
import { portraitTombstonesRepository } from '@/infrastructure/indexeddb/portrait-tombstones-repository'
import { resetPortraitSuppressionMigrationCacheForTests } from '@/infrastructure/storage/migrate-portrait-suppressions-to-tombstones'

const OWNER = '11111111-1111-4111-8111-111111111111'
const NOW = '2026-12-11T00:00:00.000Z'

const prefTextRef = vi.hoisted(() => ({ text: '关注主题：\n- TypeScript' }))

vi.mock('@/infrastructure/indexeddb/user-preferences-repository', () => ({
  userPreferencesRepository: {
    listByOwner: vi.fn(async () => [
      {
        id: 'pref-1',
        ownerId: OWNER,
        text: prefTextRef.text,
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

function fact(value: string): PortraitFactRecord {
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

describe('writePreferenceChips · tombstone', () => {
  beforeEach(async () => {
    resetPortraitSuppressionMigrationCacheForTests()
    prefTextRef.text = '关注主题：\n- TypeScript'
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

  it('删亲写派生条目后保存不再生', async () => {
    const row = fact('TypeScript')
    await portraitFactsRepository.put(row)
    await deletePortraitUnderstanding({
      ownerId: OWNER,
      factId: row.id,
      mode: 'immediate'
    })
    const wrote = await writePreferenceChips({
      ownerId: OWNER,
      preferenceId: 'pref-1',
      values: ['TypeScript'],
      sourceType: 'manual',
      preferenceText: prefTextRef.text
    })
    expect(wrote.written).toBe(0)
    expect(wrote.skipped).toBe(1)
    const again = await portraitFactsRepository.getById(row.id)
    expect(again?.state).toBe('invalid')
  })

  it('文本新增该主题后复活', async () => {
    const row = fact('TypeScript')
    await portraitFactsRepository.put(row)
    await deletePortraitUnderstanding({
      ownerId: OWNER,
      factId: row.id,
      mode: 'immediate'
    })
    // 先缺席
    prefTextRef.text = '关注主题：\n- Rust'
    await writePreferenceChips({
      ownerId: OWNER,
      preferenceId: 'pref-1',
      values: ['TypeScript'],
      sourceType: 'manual',
      preferenceText: prefTextRef.text
    })
    const mid = await portraitTombstonesRepository.getById(row.id)
    expect(mid?.clearedFromText).toBe(true)
    // 再新增
    prefTextRef.text = '关注主题：\n- TypeScript'
    const wrote = await writePreferenceChips({
      ownerId: OWNER,
      preferenceId: 'pref-1',
      values: ['TypeScript'],
      sourceType: 'manual',
      preferenceText: prefTextRef.text
    })
    expect(wrote.written).toBe(1)
    expect(await portraitTombstonesRepository.getById(row.id)).toBeNull()
    const live = await portraitFactsRepository.getById(row.id)
    expect(live?.state).toBe('verified')
  })

  it('清除全部后保存不整批再生', async () => {
    prefTextRef.text = '关注主题：\n- TypeScript\n- Rust'
    await portraitFactsRepository.put(fact('TypeScript'))
    await portraitFactsRepository.put(fact('Rust'))
    const cleared = await clearAllPortraitUnderstanding(OWNER)
    expect(cleared.clearedFacts).toBe(2)
    expect(cleared.tombstonesWritten).toBe(2)
    const wrote = await writePreferenceChips({
      ownerId: OWNER,
      preferenceId: 'pref-1',
      values: ['TypeScript', 'Rust'],
      sourceType: 'manual',
      preferenceText: prefTextRef.text
    })
    expect(wrote.written).toBe(0)
    expect(wrote.skipped).toBe(2)
  })
})
