/**
 * A3 复活门：删条目 → 文本移除主题并保存 → 写回主题并保存 → 复活且清墓碑。
 * 中间不手动构造写芯片来置 cleared（只走保存成功扫描）。
 */
import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { deletePortraitUnderstanding } from '@/application/preferences/delete-portrait-understanding'
import { syncPortraitTombstonesClearedFromPreferenceText } from '@/application/preferences/sync-portrait-tombstones-cleared'
import { writePreferenceChips } from '@/application/preferences/write-preference-chips'
import { buildPortraitFactId, type PortraitFactRecord } from '@/core/portrait/portrait-facts'
import { MEMORY_DATABASE_NAME, MEMORY_DATABASE_VERSION } from '@/infrastructure/indexeddb/constants'
import { upgradeMemoryDatabase } from '@/infrastructure/indexeddb/memory-db-definition'
import { portraitFactsRepository } from '@/infrastructure/indexeddb/portrait-facts-repository'
import { portraitTombstonesRepository } from '@/infrastructure/indexeddb/portrait-tombstones-repository'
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

describe('syncPortraitTombstonesCleared · 真实保存路径', () => {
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

  it('删条目→文本移除主题→保存→写回主题→保存：复活且清墓碑', async () => {
    await userPreferencesRepository.create({
      id: PREF_ID,
      ownerId: OWNER,
      text: '关注主题：\n- TypeScript',
      source: 'manual',
      nowIso: NOW
    })
    const row = fact('TypeScript')
    await portraitFactsRepository.put(row)

    await deletePortraitUnderstanding({
      ownerId: OWNER,
      factId: row.id,
      mode: 'immediate'
    })
    const afterDelete = await portraitTombstonesRepository.getById(row.id)
    expect(afterDelete?.themeInTextAtDelete).toBe(true)
    expect(afterDelete?.clearedFromText).toBe(false)

    // 文本移除主题并保存（只扫墓碑，不写芯片）
    const removed = await userPreferencesRepository.updateText({
      id: PREF_ID,
      ownerId: OWNER,
      text: '关注主题：\n- Rust'
    })
    const clearedCount = await syncPortraitTombstonesClearedFromPreferenceText({
      ownerId: OWNER,
      preferenceText: removed.text
    })
    expect(clearedCount).toBe(1)
    const mid = await portraitTombstonesRepository.getById(row.id)
    expect(mid?.clearedFromText).toBe(true)
    // 此时尚未写芯片 → 事实仍 invalid
    expect((await portraitFactsRepository.getById(row.id))?.state).toBe('invalid')

    // 写回主题并保存，再自动提炼写芯片（读库正文，不注入 preferenceText）
    await userPreferencesRepository.updateText({
      id: PREF_ID,
      ownerId: OWNER,
      text: '关注主题：\n- TypeScript'
    })
    await syncPortraitTombstonesClearedFromPreferenceText({
      ownerId: OWNER,
      preferenceText: '关注主题：\n- TypeScript'
    })
    const wrote = await writePreferenceChips({
      ownerId: OWNER,
      preferenceId: PREF_ID,
      values: ['TypeScript'],
      sourceType: 'manual'
    })
    expect(wrote.written).toBe(1)
    expect(wrote.skipped).toBe(0)
    expect(await portraitTombstonesRepository.getById(row.id)).toBeNull()
    const live = await portraitFactsRepository.getById(row.id)
    expect(live?.state).toBe('verified')
    expect(live?.inPortrait).toBe(true)
  })
})
