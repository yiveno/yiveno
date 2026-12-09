/**
 * user_preferences：v12→v13 建表 + CRUD / 上限。
 */

import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it } from 'vitest'

import {
  USER_PREFERENCE_COUNT_MAX,
  USER_PREFERENCE_TEXT_MAX
} from '@/core/preferences/user-preference'
import {
  MEMORY_DATABASE_NAME,
  MEMORY_DATABASE_VERSION,
  USER_PREFERENCES_STORE
} from '@/infrastructure/indexeddb/constants'
import { upgradeMemoryDatabase } from '@/infrastructure/indexeddb/memory-db-definition'
import {
  UserPreferenceLimitError,
  userPreferencesRepository
} from '@/infrastructure/indexeddb/user-preferences-repository'

const OWNER = '22222222-2222-4222-8222-222222222222'

/** 打开指定版本；onupgradeneeded 走正式 upgradeMemoryDatabase。 */
function openMemoryDbAtVersion(version: number): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(MEMORY_DATABASE_NAME, version)
    request.onupgradeneeded = event => {
      const database = request.result
      const transaction = request.transaction
      if (!transaction) {
        reject(new Error('upgrade 缺少 transaction'))
        return
      }
      upgradeMemoryDatabase(database, transaction, event.oldVersion, Number(event.newVersion))
    }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error ?? new Error('open failed'))
  })
}

describe('user_preferences v13', () => {
  beforeEach(async () => {
    await new Promise<void>((resolve, reject) => {
      const req = indexedDB.deleteDatabase(MEMORY_DATABASE_NAME)
      req.onsuccess = () => resolve()
      req.onerror = () => reject(req.error ?? new Error('delete failed'))
      req.onblocked = () => resolve()
    })
  })

  it('v12→v13 建 user_preferences store', async () => {
    const v12 = await openMemoryDbAtVersion(12)
    expect(v12.objectStoreNames.contains(USER_PREFERENCES_STORE)).toBe(false)
    v12.close()

    const v13 = await openMemoryDbAtVersion(MEMORY_DATABASE_VERSION)
    expect(v13.objectStoreNames.contains(USER_PREFERENCES_STORE)).toBe(true)
    v13.close()
  })

  it('CRUD 与单段/总数上限诚实报错', async () => {
    const db = await openMemoryDbAtVersion(MEMORY_DATABASE_VERSION)
    db.close()

    const created = await userPreferencesRepository.create({
      id: crypto.randomUUID(),
      ownerId: OWNER,
      text: 'hello preference',
      source: 'manual'
    })
    expect(created.text).toBe('hello preference')
    const listed = await userPreferencesRepository.listByOwner(OWNER)
    expect(listed).toHaveLength(1)

    await expect(
      userPreferencesRepository.create({
        id: crypto.randomUUID(),
        ownerId: OWNER,
        text: 'x'.repeat(USER_PREFERENCE_TEXT_MAX + 1),
        source: 'manual'
      })
    ).rejects.toBeInstanceOf(UserPreferenceLimitError)

    for (let i = listed.length; i < USER_PREFERENCE_COUNT_MAX; i += 1) {
      await userPreferencesRepository.create({
        id: crypto.randomUUID(),
        ownerId: OWNER,
        text: `note ${i}`,
        source: 'imported',
        sourceLabel: 'ChatGPT'
      })
    }
    await expect(
      userPreferencesRepository.create({
        id: crypto.randomUUID(),
        ownerId: OWNER,
        text: 'overflow',
        source: 'manual'
      })
    ).rejects.toMatchObject({ errorCode: 'PREFERENCE_COUNT_EXCEEDED' })

    const deleted = await userPreferencesRepository.deleteById(OWNER, created.id)
    expect(deleted).toBe(true)
    await userPreferencesRepository.clearByOwner(OWNER)
    expect(await userPreferencesRepository.listByOwner(OWNER)).toEqual([])
  })
})
