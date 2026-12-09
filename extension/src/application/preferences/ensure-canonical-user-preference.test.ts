/**
 * canonical 偏好迁移：多段合并 / 单段不变 / 空库无段；幂等。
 */
import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it } from 'vitest'

import { ensureCanonicalUserPreference } from '@/application/preferences/ensure-canonical-user-preference'
import { MEMORY_DATABASE_NAME, MEMORY_DATABASE_VERSION } from '@/infrastructure/indexeddb/constants'
import { upgradeMemoryDatabase } from '@/infrastructure/indexeddb/memory-db-definition'
import { userPreferencesRepository } from '@/infrastructure/indexeddb/user-preferences-repository'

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
})
