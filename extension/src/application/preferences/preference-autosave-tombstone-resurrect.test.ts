/**
 * A3 真机路径：自动保存入口 → 解析候选 → 自动提炼写芯片 → 墓碑复活。
 * 不直调 sync/writePreferenceChips；走 UPDATE_USER_PREFERENCE + PARSE_PREFERENCE_IMPORT
 * （与 Settings 自动保存 / scheduleAutoExtract 同序）。
 */
import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { deletePortraitUnderstanding } from '@/application/preferences/delete-portrait-understanding'
import { selectAutoExtractChipTexts } from '@/core/preferences/select-auto-extract-chips'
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

vi.mock('@/infrastructure/identity/local-profile-service', () => ({
  getCurrentOwnerId: vi.fn(async () => OWNER)
}))

vi.mock('@/infrastructure/ai/preference-parse-api-client', () => ({
  requestPreferenceAiParse: vi.fn()
}))

vi.mock('@/infrastructure/ai/preference-optimize-api-client', () => ({
  requestPreferenceOptimize: vi.fn()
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

describe('自动保存入口 · 墓碑复活', () => {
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

    await userPreferencesRepository.create({
      id: PREF_ID,
      ownerId: OWNER,
      text: '关注主题：\n- TypeScript',
      source: 'manual',
      nowIso: NOW
    })
  })

  it('删芯片→去文自动保存→写回自动保存+提炼：复活且清墓碑', async () => {
    const { handleUpdateUserPreference, handleParsePreferenceImport } =
      await import('@/background/handlers/preference-handler')

    const row = fact('TypeScript')
    await portraitFactsRepository.put(row)
    await deletePortraitUnderstanding({
      ownerId: OWNER,
      factId: row.id,
      mode: 'immediate'
    })
    expect((await portraitTombstonesRepository.getById(row.id))?.clearedFromText).toBe(false)

    // ① 自动保存：文本移除主题（handler 内 sync cleared）
    const removeSave = await handleUpdateUserPreference({
      id: PREF_ID,
      text: '关注主题：\n- Rust'
    })
    expect(removeSave.ok).toBe(true)
    expect((await portraitTombstonesRepository.getById(row.id))?.clearedFromText).toBe(true)

    // ② 自动保存：写回主题
    const restoreText = '关注主题：\n- TypeScript'
    const restoreSave = await handleUpdateUserPreference({
      id: PREF_ID,
      text: restoreText
    })
    expect(restoreSave.ok).toBe(true)

    // ③ 自动提炼：PARSE（须不把已可复活主题标 suppressed）→ select → UPDATE chips
    const parseRes = await handleParsePreferenceImport({
      text: restoreText,
      localOnly: true,
      locale: 'zh_CN'
    })
    expect(parseRes.ok).toBe(true)
    if (!parseRes.ok || parseRes.path !== 'template') {
      throw new Error(`expected template parse, got ${JSON.stringify(parseRes)}`)
    }
    const typescriptCand = parseRes.candidates.find(
      c => c.text.trim().toLowerCase() === 'typescript'
    )
    expect(typescriptCand).toBeTruthy()
    expect(typescriptCand?.suppressed).not.toBe(true)

    const existing = new Set<string>()
    const chipTexts = selectAutoExtractChipTexts(parseRes.candidates, existing)
    expect(chipTexts.map(t => t.trim().toLowerCase())).toContain('typescript')

    const writeRes = await handleUpdateUserPreference({
      id: PREF_ID,
      text: restoreText,
      chips: chipTexts
    })
    expect(writeRes.ok).toBe(true)
    if (!writeRes.ok) {
      throw new Error('write failed')
    }
    expect(writeRes.chipsWritten).toBeGreaterThanOrEqual(1)
    expect(await portraitTombstonesRepository.getById(row.id)).toBeNull()
    const live = await portraitFactsRepository.getById(row.id)
    expect(live?.state).toBe('verified')
    expect(live?.inPortrait).toBe(true)
  })
})
