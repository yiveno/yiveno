import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { deletePortraitUnderstanding } from '@/application/preferences/delete-portrait-understanding'
import { buildPortraitFactId } from '@/core/portrait/portrait-facts'
import { MEMORY_DATABASE_NAME, MEMORY_DATABASE_VERSION } from '@/infrastructure/indexeddb/constants'
import { upgradeMemoryDatabase } from '@/infrastructure/indexeddb/memory-db-definition'
import { portraitFactsRepository } from '@/infrastructure/indexeddb/portrait-facts-repository'
import { userPreferencesRepository } from '@/infrastructure/indexeddb/user-preferences-repository'
import { listPortraitSuppressions } from '@/infrastructure/storage/portrait-suppression-storage'

const OWNER = '33333333-3333-4333-8333-333333333333'
const NOW = '2026-12-09T00:00:00.000Z'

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
        }),
        remove: vi.fn(async (keys: string | string[]) => {
          for (const key of Array.isArray(keys) ? keys : [keys]) {
            delete store[key]
          }
        })
      }
    }
  }
}

async function openDb(): Promise<void> {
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
}

describe('deletePortraitUnderstanding 三选一', () => {
  beforeEach(async () => {
    vi.stubGlobal(
      'chrome',
      createChromeStorageMock({
        'yiveno.portraitInferenceSuppressions': []
      })
    )
    await openDb()
  })

  it('fact_only 默认只置 invalid', async () => {
    const id = buildPortraitFactId(OWNER, 'contentTerm', 'rag')
    await portraitFactsRepository.put({
      id,
      ownerId: OWNER,
      slot: 'contentTerm',
      value: 'rag',
      credibility: 0.7,
      state: 'corroborated',
      sources: [{ type: 'manual', ref: 'preference:p1', score: 0.7, observedAt: NOW }],
      inPortrait: true,
      createdAt: NOW,
      updatedAt: NOW
    })
    const result = await deletePortraitUnderstanding({
      ownerId: OWNER,
      factId: id,
      mode: 'fact_only'
    })
    expect(result).toEqual({ ok: true, mode: 'fact_only' })
    const row = await portraitFactsRepository.getById(id)
    expect(row?.state).toBe('invalid')
    expect(row?.inPortrait).toBe(false)
  })

  it('with_source 对行为源拒绝并提示', async () => {
    const id = buildPortraitFactId(OWNER, 'contentTerm', 'github.com')
    await portraitFactsRepository.put({
      id,
      ownerId: OWNER,
      slot: 'contentTerm',
      value: 'github.com',
      credibility: 0.8,
      state: 'corroborated',
      sources: [{ type: 'behavior', ref: 'behavior:github.com', score: 0.8, observedAt: NOW }],
      inPortrait: true,
      createdAt: NOW,
      updatedAt: NOW
    })
    const result = await deletePortraitUnderstanding({
      ownerId: OWNER,
      factId: id,
      mode: 'with_source'
    })
    expect(result).toMatchObject({
      ok: false,
      errorCode: 'SOURCE_NOT_DELETABLE_HERE',
      hint: 'behavior'
    })
  })

  it('suppress 认全部 sources 类型（不仅首源）', async () => {
    const id = buildPortraitFactId(OWNER, 'contentTerm', 'hybrid')
    await portraitFactsRepository.put({
      id,
      ownerId: OWNER,
      slot: 'contentTerm',
      value: 'hybrid',
      credibility: 0.7,
      state: 'corroborated',
      sources: [
        { type: 'manual', ref: 'preference:p', score: 0.7, observedAt: NOW },
        { type: 'imported', ref: 'imported:standalone', score: 0.7, observedAt: NOW }
      ],
      inPortrait: true,
      createdAt: NOW,
      updatedAt: NOW
    })
    const result = await deletePortraitUnderstanding({
      ownerId: OWNER,
      factId: id,
      mode: 'suppress_source_type'
    })
    expect(result.ok).toBe(true)
    const rules = await listPortraitSuppressions(OWNER)
    expect(rules.some(r => r.value === 'hybrid' && r.sourceType === 'manual')).toBe(true)
    expect(rules.some(r => r.value === 'hybrid' && r.sourceType === 'imported')).toBe(true)
  })

  it('with_source 可连带删亲写段；suppress 记抑制规则', async () => {
    const prefId = crypto.randomUUID()
    await userPreferencesRepository.create({
      id: prefId,
      ownerId: OWNER,
      text: 'I care about RAG',
      source: 'manual',
      nowIso: NOW
    })
    const id = buildPortraitFactId(OWNER, 'contentTerm', 'rag')
    await portraitFactsRepository.put({
      id,
      ownerId: OWNER,
      slot: 'contentTerm',
      value: 'rag',
      credibility: 0.7,
      state: 'corroborated',
      sources: [{ type: 'manual', ref: `preference:${prefId}`, score: 0.7, observedAt: NOW }],
      inPortrait: true,
      createdAt: NOW,
      updatedAt: NOW
    })
    const withSource = await deletePortraitUnderstanding({
      ownerId: OWNER,
      factId: id,
      mode: 'with_source'
    })
    expect(withSource.ok).toBe(true)
    expect(await userPreferencesRepository.getById(prefId)).toBeNull()

    const id2 = buildPortraitFactId(OWNER, 'contentTerm', 'llm')
    await portraitFactsRepository.put({
      id: id2,
      ownerId: OWNER,
      slot: 'contentTerm',
      value: 'llm',
      credibility: 0.4,
      state: 'unconfirmed',
      sources: [{ type: 'inference', ref: 'note:n1', score: 0.4, observedAt: NOW }],
      inPortrait: false,
      createdAt: NOW,
      updatedAt: NOW
    })
    const suppress = await deletePortraitUnderstanding({
      ownerId: OWNER,
      factId: id2,
      mode: 'suppress_source_type'
    })
    expect(suppress.ok).toBe(true)
    const rules = await listPortraitSuppressions(OWNER)
    expect(rules.some(r => r.value === 'llm' && r.sourceType === 'inference')).toBe(true)
  })
})
