/**
 * 清除全部了解：只清画像行，保留抑制规则；损坏行一并清。
 */
import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { clearAllPortraitUnderstanding } from '@/application/preferences/clear-all-portrait-understanding'
import { buildPortraitFactId } from '@/core/portrait/portrait-facts'
import {
  MEMORY_DATABASE_NAME,
  MEMORY_DATABASE_VERSION,
  PORTRAIT_FACTS_STORE
} from '@/infrastructure/indexeddb/constants'
import { upgradeMemoryDatabase } from '@/infrastructure/indexeddb/memory-db-definition'
import { indexedDBManager, requestToPromise } from '@/infrastructure/indexeddb/manager'
import { portraitFactsRepository } from '@/infrastructure/indexeddb/portrait-facts-repository'
import {
  addPortraitSuppression,
  listPortraitSuppressions
} from '@/infrastructure/storage/portrait-suppression-storage'

const OWNER = '66666666-6666-4666-8666-666666666666'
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

describe('clearAllPortraitUnderstanding', () => {
  beforeEach(async () => {
    vi.stubGlobal(
      'chrome',
      createChromeStorageMock({
        'yiveno.portraitInferenceSuppressions': []
      })
    )
    await openDb()
  })

  it('只清画像事实，保留抑制规则', async () => {
    const id = buildPortraitFactId(OWNER, 'contentTerm', 'rag')
    await portraitFactsRepository.put({
      id,
      ownerId: OWNER,
      slot: 'contentTerm',
      value: 'rag',
      credibility: 0.7,
      state: 'corroborated',
      sources: [{ type: 'manual', ref: 'preference:p', score: 0.7, observedAt: NOW }],
      inPortrait: true,
      createdAt: NOW,
      updatedAt: NOW
    })
    await addPortraitSuppression({
      ownerId: OWNER,
      value: 'llm',
      sourceType: 'inference',
      createdAt: NOW
    })
    const result = await clearAllPortraitUnderstanding(OWNER)
    expect(result.clearedFacts).toBe(1)
    expect(await portraitFactsRepository.listByOwner(OWNER)).toHaveLength(0)
    const rules = await listPortraitSuppressions(OWNER)
    expect(rules).toHaveLength(1)
    expect(rules[0]?.value).toBe('llm')
  })

  it('clearByOwner 一并清除 Zod 失败的损坏行', async () => {
    await portraitFactsRepository.ensureReady()
    await indexedDBManager.withTransaction(PORTRAIT_FACTS_STORE, 'readwrite', async tx => {
      const store = tx.objectStore(PORTRAIT_FACTS_STORE)
      await requestToPromise(
        store.put({
          id: `${OWNER}\0contentTerm\0corrupt`,
          ownerId: OWNER,
          // 故意缺必填字段，使 list 解析失败
          slot: 'contentTerm'
        })
      )
    })
    const cleared = await portraitFactsRepository.clearByOwner(OWNER)
    expect(cleared).toBe(1)
    await portraitFactsRepository.ensureReady()
    await indexedDBManager.withTransaction(PORTRAIT_FACTS_STORE, 'readonly', async tx => {
      const all = await requestToPromise(tx.objectStore(PORTRAIT_FACTS_STORE).getAll())
      const leftover = (Array.isArray(all) ? all : []).filter(
        (row: unknown) =>
          row != null && typeof row === 'object' && (row as { ownerId?: string }).ownerId === OWNER
      )
      expect(leftover).toHaveLength(0)
    })
  })
})
