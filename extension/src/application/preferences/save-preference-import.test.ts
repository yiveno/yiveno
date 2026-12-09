/**
 * 导入保存：敏感默认不进亲写；取消原文时芯片仍落库。
 */
import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it } from 'vitest'

import { savePreferenceImport } from '@/application/preferences/save-preference-import'
import {
  buildPreferenceImportStatementTexts,
  mapPreferenceAiProposalToPreview,
  parsePreferenceImportPaste
} from '@/core/preferences/parse-preference-import'
import { MEMORY_DATABASE_NAME, MEMORY_DATABASE_VERSION } from '@/infrastructure/indexeddb/constants'
import { upgradeMemoryDatabase } from '@/infrastructure/indexeddb/memory-db-definition'
import { portraitFactsRepository } from '@/infrastructure/indexeddb/portrait-facts-repository'
import { userPreferencesRepository } from '@/infrastructure/indexeddb/user-preferences-repository'

const OWNER = '55555555-5555-4555-8555-555555555555'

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

describe('savePreferenceImport', () => {
  beforeEach(async () => {
    await openDb()
  })

  it('模板含敏感段：默认保存后亲写段不含敏感行', async () => {
    const parsed = parsePreferenceImportPaste(`关注主题：
- 向量检索

敏感信息：
- 家庭住址某某路
`)
    expect(parsed.kind).toBe('template')
    if (parsed.kind !== 'template') {
      return
    }
    const statements = buildPreferenceImportStatementTexts(parsed.candidates)
    const chips = parsed.candidates.filter(c => c.selected).map(c => c.text)
    const result = await savePreferenceImport({
      ownerId: OWNER,
      statements,
      chips
    })
    expect(result.ok).toBe(true)
    if (!result.ok) {
      return
    }
    expect(result.savedStatements).toBe(1)
    const prefs = await userPreferencesRepository.listByOwner(OWNER)
    expect(prefs).toHaveLength(1)
    expect(prefs[0]!.text).toContain('向量检索')
    expect(prefs[0]!.text).not.toContain('家庭住址某某路')
  })

  it('AI 路含敏感段：默认保存后亲写段不含敏感行', async () => {
    const preview = mapPreferenceAiProposalToPreview({
      statements: ['raw dump should not be used when chips exist'],
      chips: [
        { text: 'retrieval', sectionKey: 'Topics I follow' },
        { text: 'passport number', sensitive: true, sectionKey: 'Sensitive' }
      ]
    })
    const statements = buildPreferenceImportStatementTexts(preview.candidates)
    const chips = preview.candidates.filter(c => c.selected).map(c => c.text)
    const result = await savePreferenceImport({
      ownerId: OWNER,
      statements,
      chips
    })
    expect(result.ok).toBe(true)
    if (!result.ok) {
      return
    }
    const prefs = await userPreferencesRepository.listByOwner(OWNER)
    expect(prefs).toHaveLength(1)
    expect(prefs[0]!.text).toContain('retrieval')
    expect(prefs[0]!.text).not.toContain('passport number')
  })

  it('取消原文时芯片仍落库（imported:standalone），计数一致', async () => {
    const result = await savePreferenceImport({
      ownerId: OWNER,
      statements: [],
      chips: ['rag', 'hybrid']
    })
    expect(result.ok).toBe(true)
    if (!result.ok) {
      return
    }
    expect(result.savedStatements).toBe(0)
    expect(result.savedChips).toBe(2)
    expect(result.preferenceIds).toEqual([])
    const prefs = await userPreferencesRepository.listByOwner(OWNER)
    expect(prefs).toHaveLength(0)
    const facts = await portraitFactsRepository.listByOwner(OWNER)
    expect(facts).toHaveLength(2)
    expect(facts.every(f => f.sources.some(s => s.ref === 'imported:standalone'))).toBe(true)
  })
})
