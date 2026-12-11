/**
 * 确认晋升新建前查墓碑：被抑制不复活；亲写再现可清墓碑后晋升。
 */
import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { promotePortraitOnConfirm } from '@/application/portrait/promote-portrait-facts'
import { buildPortraitFactId } from '@/core/portrait/portrait-facts'
import type { ScoredCondition } from '@/core/recall/condition-credibility'
import { MEMORY_DATABASE_NAME, MEMORY_DATABASE_VERSION } from '@/infrastructure/indexeddb/constants'
import { upgradeMemoryDatabase } from '@/infrastructure/indexeddb/memory-db-definition'
import { portraitFactsRepository } from '@/infrastructure/indexeddb/portrait-facts-repository'
import { portraitTombstonesRepository } from '@/infrastructure/indexeddb/portrait-tombstones-repository'
import { resetPortraitSuppressionMigrationCacheForTests } from '@/infrastructure/storage/migrate-portrait-suppressions-to-tombstones'

const OWNER = '11111111-1111-4111-8111-111111111111'
const NOW = '2026-12-11T12:00:00.000Z'

vi.mock('@/infrastructure/identity/local-profile-service', () => ({
  getCurrentOwnerId: vi.fn(async () => OWNER)
}))

vi.mock('@/infrastructure/indexeddb/user-preferences-repository', () => ({
  userPreferencesRepository: {
    listByOwner: vi.fn(async () => [])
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

function condition(value: string): ScoredCondition {
  return {
    slot: 'contentTerm',
    value,
    credibility: 0.7,
    source: 'statement',
    certainty: 'firm',
    lastMentionedTurn: 0,
    effectiveAtMs: Date.parse(NOW),
    active: true
  }
}

describe('promotePortraitOnConfirm · tombstone', () => {
  beforeEach(async () => {
    resetPortraitSuppressionMigrationCacheForTests()
    vi.stubGlobal('chrome', createChromeStorageMock())
    indexedDB.deleteDatabase(MEMORY_DATABASE_NAME)
    await new Promise<void>((resolve, reject) => {
      const req = indexedDB.open(MEMORY_DATABASE_NAME, MEMORY_DATABASE_VERSION)
      req.onupgradeneeded = () => {
        upgradeMemoryDatabase(req.result, req.transaction!, 0)
      }
      req.onsuccess = () => {
        req.result.close()
        resolve()
      }
      req.onerror = () => reject(req.error)
    })
  })

  it('被抑制主题确认晋升不新建', async () => {
    const id = buildPortraitFactId(OWNER, 'contentTerm', 'typescript')
    await portraitTombstonesRepository.putMany([
      {
        id,
        ownerId: OWNER,
        slot: 'contentTerm',
        value: 'typescript',
        preferenceTextVersion: 't1',
        themeInTextAtDelete: true,
        clearedFromText: false,
        deletedAt: NOW
      }
    ])
    const result = await promotePortraitOnConfirm({
      conditions: [condition('TypeScript')],
      preferenceText: '关注主题：\n- TypeScript'
    })
    expect(result.promoted).toBe(0)
    expect(result.skippedTombstone).toBe(1)
    expect(await portraitFactsRepository.getById(id)).toBeNull()
  })

  it('亲写缺席后再出现：可复活并清墓碑后晋升', async () => {
    const id = buildPortraitFactId(OWNER, 'contentTerm', 'typescript')
    await portraitTombstonesRepository.putMany([
      {
        id,
        ownerId: OWNER,
        slot: 'contentTerm',
        value: 'typescript',
        preferenceTextVersion: 't1',
        themeInTextAtDelete: true,
        clearedFromText: true,
        deletedAt: NOW
      }
    ])
    const result = await promotePortraitOnConfirm({
      conditions: [condition('TypeScript')],
      preferenceText: '关注主题：\n- TypeScript'
    })
    expect(result.promoted).toBe(1)
    expect(result.skippedTombstone).toBe(0)
    const fact = await portraitFactsRepository.getById(id)
    expect(fact).toBeTruthy()
    expect(await portraitTombstonesRepository.getById(id)).toBeNull()
  })
})
