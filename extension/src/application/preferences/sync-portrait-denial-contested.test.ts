/**
 * 亲写否定：保存路径标 contested；否定句芯片不写入正向。
 */
import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { syncPortraitContestedFromPreferenceDenials } from '@/application/preferences/sync-portrait-denial-contested'
import { writePreferenceChips } from '@/application/preferences/write-preference-chips'
import { buildPortraitFactId, type PortraitFactRecord } from '@/core/portrait/portrait-facts'
import { MEMORY_DATABASE_NAME, MEMORY_DATABASE_VERSION } from '@/infrastructure/indexeddb/constants'
import { upgradeMemoryDatabase } from '@/infrastructure/indexeddb/memory-db-definition'
import { portraitFactsRepository } from '@/infrastructure/indexeddb/portrait-facts-repository'
import { userPreferencesRepository } from '@/infrastructure/indexeddb/user-preferences-repository'
import { resetPortraitSuppressionMigrationCacheForTests } from '@/infrastructure/storage/migrate-portrait-suppressions-to-tombstones'

const OWNER = '11111111-1111-4111-8111-111111111111'
const PREF_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1'
const NOW = '2026-12-11T00:00:00.000Z'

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
    sources: [{ type: 'manual', ref: `preference:${PREF_ID}`, score: 0.8, observedAt: NOW }],
    inPortrait: true,
    createdAt: NOW,
    updatedAt: NOW,
    validFrom: NOW,
    validTo: null,
    learnedAt: NOW,
    lastDecayAt: null
  }
}

describe('syncPortraitContestedFromPreferenceDenials', () => {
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

  it('已有条目同主题 → contested', async () => {
    await portraitFactsRepository.putMany([fact('React'), fact('TypeScript')])
    const updated = await syncPortraitContestedFromPreferenceDenials({
      ownerId: OWNER,
      preferenceText: '不关注 React',
      nowIso: NOW
    })
    expect(updated).toBe(1)
    const react = await portraitFactsRepository.getById(
      buildPortraitFactId(OWNER, 'contentTerm', 'React')
    )
    const ts = await portraitFactsRepository.getById(
      buildPortraitFactId(OWNER, 'contentTerm', 'TypeScript')
    )
    expect(react?.state).toBe('contested')
    expect(ts?.state).toBe('verified')
  })

  it('否定句芯片不写入正向；无已有条目不新建', async () => {
    await userPreferencesRepository.create({
      id: PREF_ID,
      ownerId: OWNER,
      text: '避免 overtime',
      source: 'manual'
    })
    const result = await writePreferenceChips({
      ownerId: OWNER,
      preferenceId: PREF_ID,
      values: ['避免 overtime'],
      sourceType: 'manual',
      preferenceText: '避免 overtime',
      nowIso: NOW
    })
    expect(result.written).toBe(0)
    expect(result.skipped).toBeGreaterThanOrEqual(1)
    const rows = await portraitFactsRepository.listByOwner(OWNER)
    expect(rows).toHaveLength(0)
  })
})
