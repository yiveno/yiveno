/**
 * 自动保存入口 · 亲写否定 → contested（与 Settings flushAutosave 同序）。
 * 路径①：正向+否定并存保存；路径②：只留否定保存。
 * 走 handleUpdateUserPreference（handler 内 syncPortraitContestedFromPreferenceDenials）。
 */
import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { selectAutoExtractChipTexts } from '@/core/preferences/select-auto-extract-chips'
import { buildPortraitFactId, type PortraitFactRecord } from '@/core/portrait/portrait-facts'
import { resolvePortraitTrustTier } from '@/core/portrait/portrait-trust-tier'
import { MEMORY_DATABASE_NAME, MEMORY_DATABASE_VERSION } from '@/infrastructure/indexeddb/constants'
import { upgradeMemoryDatabase } from '@/infrastructure/indexeddb/memory-db-definition'
import { portraitFactsRepository } from '@/infrastructure/indexeddb/portrait-facts-repository'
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

describe('自动保存入口 · 亲写否定 contested', () => {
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
      text: '关注主题：\n- React\n- TypeScript',
      source: 'manual',
      nowIso: NOW
    })
    await portraitFactsRepository.putMany([fact('React'), fact('TypeScript')])
  })

  it('路径①：正向+否定并存自动保存 → React contested 且四档有争议', async () => {
    const { handleUpdateUserPreference, handleParsePreferenceImport } =
      await import('@/background/handlers/preference-handler')

    const mixedText = '关注主题：\n- TypeScript\n- 不关注 React'
    const save = await handleUpdateUserPreference({
      id: PREF_ID,
      text: mixedText
    })
    expect(save.ok).toBe(true)

    const reactId = buildPortraitFactId(OWNER, 'contentTerm', 'React')
    const tsId = buildPortraitFactId(OWNER, 'contentTerm', 'TypeScript')
    const react = await portraitFactsRepository.getById(reactId)
    const ts = await portraitFactsRepository.getById(tsId)
    expect(react?.state).toBe('contested')
    expect(resolvePortraitTrustTier(react!)).toBe('contested')
    expect(ts?.state).toBe('verified')
    expect(resolvePortraitTrustTier(ts!)).toBe('confirmed')

    // 同序自动提炼：否定句不进芯片；再 UPDATE chips 后 contested 仍在
    const parseRes = await handleParsePreferenceImport({
      text: mixedText,
      localOnly: true,
      locale: 'zh_CN'
    })
    expect(parseRes.ok).toBe(true)
    if (!parseRes.ok || parseRes.path !== 'template') {
      throw new Error(`expected template parse, got ${JSON.stringify(parseRes)}`)
    }
    const chipTexts = selectAutoExtractChipTexts(
      parseRes.candidates,
      new Set(['typescript']),
      mixedText
    )
    expect(chipTexts.map(t => t.toLowerCase())).not.toContain('react')
    expect(chipTexts.some(t => t.includes('不关注'))).toBe(false)

    const writeRes = await handleUpdateUserPreference({
      id: PREF_ID,
      text: mixedText,
      chips: chipTexts.length > 0 ? chipTexts : ['TypeScript']
    })
    expect(writeRes.ok).toBe(true)
    const reactAfter = await portraitFactsRepository.getById(reactId)
    expect(reactAfter?.state).toBe('contested')
    expect(resolvePortraitTrustTier(reactAfter!)).toBe('contested')
  })

  it('路径②：只留否定自动保存 → 原条目 contested 且四档有争议', async () => {
    const { handleUpdateUserPreference } = await import('@/background/handlers/preference-handler')

    const denialOnly = '不关注 React'
    const save = await handleUpdateUserPreference({
      id: PREF_ID,
      text: denialOnly
    })
    expect(save.ok).toBe(true)

    const react = await portraitFactsRepository.getById(
      buildPortraitFactId(OWNER, 'contentTerm', 'React')
    )
    const ts = await portraitFactsRepository.getById(
      buildPortraitFactId(OWNER, 'contentTerm', 'TypeScript')
    )
    expect(react?.state).toBe('contested')
    expect(resolvePortraitTrustTier(react!)).toBe('contested')
    // TypeScript 未否定 → 仍 verified
    expect(ts?.state).toBe('verified')
  })
})
