/**
 * canonical 偏好迁移：多段合并 / 单段不变 / 空库无段；幂等；超旧 4000 全文无损。
 */
import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it } from 'vitest'

import { ensureCanonicalUserPreference } from '@/application/preferences/ensure-canonical-user-preference'
import { USER_PREFERENCE_TEXT_MAX } from '@/core/preferences/user-preference'
import { MEMORY_DATABASE_NAME, MEMORY_DATABASE_VERSION } from '@/infrastructure/indexeddb/constants'
import { upgradeMemoryDatabase } from '@/infrastructure/indexeddb/memory-db-definition'
import {
  UserPreferenceLimitError,
  userPreferencesRepository
} from '@/infrastructure/indexeddb/user-preferences-repository'

const OWNER = '66666666-6666-4666-8666-666666666666'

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

describe('ensureCanonicalUserPreference', () => {
  beforeEach(async () => {
    await openDb()
  })

  it('空库 → null', async () => {
    expect(await ensureCanonicalUserPreference(OWNER)).toBeNull()
  })

  it('单段不变（幂等）', async () => {
    const created = await userPreferencesRepository.create({
      id: crypto.randomUUID(),
      ownerId: OWNER,
      text: 'only one',
      source: 'manual'
    })
    const first = await ensureCanonicalUserPreference(OWNER)
    expect(first).toMatchObject({ id: created.id, text: 'only one' })
    const second = await ensureCanonicalUserPreference(OWNER)
    expect(second).toMatchObject({ id: created.id, text: 'only one' })
    expect(await userPreferencesRepository.listByOwner(OWNER)).toHaveLength(1)
  })

  it('多段按 createdAt 升序空行拼接，保留最近导入来源', async () => {
    const idA = crypto.randomUUID()
    const idB = crypto.randomUUID()
    const idC = crypto.randomUUID()
    await userPreferencesRepository.put({
      id: idA,
      ownerId: OWNER,
      kind: 'statement',
      text: 'alpha',
      source: 'manual',
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z'
    })
    await userPreferencesRepository.put({
      id: idB,
      ownerId: OWNER,
      kind: 'statement',
      text: 'beta',
      source: 'imported',
      sourceLabel: 'ChatGPT',
      createdAt: '2026-02-01T00:00:00.000Z',
      updatedAt: '2026-02-01T00:00:00.000Z'
    })
    await userPreferencesRepository.put({
      id: idC,
      ownerId: OWNER,
      kind: 'statement',
      text: 'gamma',
      source: 'imported',
      sourceLabel: 'Claude',
      createdAt: '2026-03-01T00:00:00.000Z',
      updatedAt: '2026-03-01T00:00:00.000Z'
    })

    const merged = await ensureCanonicalUserPreference(OWNER)
    expect(merged).not.toBeNull()
    expect(merged!.id).toBe(idA)
    expect(merged!.text).toBe('alpha\n\nbeta\n\ngamma')
    expect(merged!.source).toBe('imported')
    expect(merged!.sourceLabel).toBe('Claude')
    expect(await userPreferencesRepository.listByOwner(OWNER)).toHaveLength(1)

    // 幂等：再跑不改
    const again = await ensureCanonicalUserPreference(OWNER)
    expect(again!.text).toBe('alpha\n\nbeta\n\ngamma')
    expect(again!.id).toBe(idA)
  })

  it('多段合计超旧 4000：合并全文无损（上限 20000）', async () => {
    expect(USER_PREFERENCE_TEXT_MAX).toBe(20000)
    const partA = 'A'.repeat(2500)
    const partB = 'B'.repeat(2500)
    const idA = crypto.randomUUID()
    const idB = crypto.randomUUID()
    await userPreferencesRepository.put({
      id: idA,
      ownerId: OWNER,
      kind: 'statement',
      text: partA,
      source: 'manual',
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z'
    })
    await userPreferencesRepository.put({
      id: idB,
      ownerId: OWNER,
      kind: 'statement',
      text: partB,
      source: 'imported',
      sourceLabel: 'ChatGPT',
      createdAt: '2026-02-01T00:00:00.000Z',
      updatedAt: '2026-02-01T00:00:00.000Z'
    })
    const expected = `${partA}\n\n${partB}`
    expect(expected.length).toBeGreaterThan(4000)
    expect(expected.length).toBeLessThanOrEqual(USER_PREFERENCE_TEXT_MAX)

    const merged = await ensureCanonicalUserPreference(OWNER)
    expect(merged!.text).toBe(expected)
    expect(merged!.text.length).toBe(expected.length)
    expect(merged!.text.startsWith('A')).toBe(true)
    expect(merged!.text.endsWith('B')).toBe(true)
    expect(await userPreferencesRepository.listByOwner(OWNER)).toHaveLength(1)
  })

  it('恢复路径同构：putMany 旧多段后 ensure 全文无损', async () => {
    const partA = 'X'.repeat(3000)
    const partB = 'Y'.repeat(3000)
    const rows = [
      {
        id: crypto.randomUUID(),
        ownerId: OWNER,
        kind: 'statement' as const,
        text: partA,
        source: 'imported' as const,
        sourceLabel: 'Claude',
        createdAt: '2026-04-01T00:00:00.000Z',
        updatedAt: '2026-04-01T00:00:00.000Z'
      },
      {
        id: crypto.randomUUID(),
        ownerId: OWNER,
        kind: 'statement' as const,
        text: partB,
        source: 'imported' as const,
        sourceLabel: 'Gemini',
        createdAt: '2026-05-01T00:00:00.000Z',
        updatedAt: '2026-05-01T00:00:00.000Z'
      }
    ]
    // 模拟 Backup 恢复 putMany（import-local-memory 同路径）
    await userPreferencesRepository.putMany(rows)
    const expected = `${partA}\n\n${partB}`
    expect(expected.length).toBeGreaterThan(4000)

    const merged = await ensureCanonicalUserPreference(OWNER)
    expect(merged!.text).toBe(expected)
    expect(merged!.sourceLabel).toBe('Gemini')
    expect(await userPreferencesRepository.listByOwner(OWNER)).toHaveLength(1)
  })

  it('合并仍超现行上限 → 抛错且不改库（禁止截断）', async () => {
    const partA = 'Z'.repeat(12000)
    const partB = 'W'.repeat(12000)
    const idA = crypto.randomUUID()
    const idB = crypto.randomUUID()
    await userPreferencesRepository.put({
      id: idA,
      ownerId: OWNER,
      kind: 'statement',
      text: partA,
      source: 'manual',
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z'
    })
    await userPreferencesRepository.put({
      id: idB,
      ownerId: OWNER,
      kind: 'statement',
      text: partB,
      source: 'manual',
      createdAt: '2026-02-01T00:00:00.000Z',
      updatedAt: '2026-02-01T00:00:00.000Z'
    })
    await expect(ensureCanonicalUserPreference(OWNER)).rejects.toBeInstanceOf(
      UserPreferenceLimitError
    )
    expect(await userPreferencesRepository.listByOwner(OWNER)).toHaveLength(2)
  })
})
