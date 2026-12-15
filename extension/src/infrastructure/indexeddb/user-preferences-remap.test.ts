/**
 * remapOwnerId 六组合 + 墓碑读路径排除。
 */

import 'fake-indexeddb/auto'

import { beforeEach, describe, expect, it } from 'vitest'

import {
  USER_PREFERENCE_TEXT_MAX,
  type UserPreferenceRecord
} from '@/core/preferences/user-preference'
import {
  initializeMemoryDatabase,
  resetMemoryDatabaseInitializationForTests
} from '@/infrastructure/indexeddb/memory-db'
import {
  UserPreferenceLimitError,
  userPreferencesRepository
} from '@/infrastructure/indexeddb/user-preferences-repository'

const FROM = '11111111-1111-4111-8111-111111111111'
const TO = '22222222-2222-4222-8222-222222222222'
const ID_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const ID_B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'

function alive(
  partial: Partial<UserPreferenceRecord> & Pick<UserPreferenceRecord, 'id' | 'ownerId' | 'text'>
): UserPreferenceRecord {
  return {
    kind: 'statement',
    source: 'manual',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-02T00:00:00.000Z',
    ...partial
  }
}

describe('userPreferencesRepository.remapOwnerId', () => {
  beforeEach(async () => {
    resetMemoryDatabaseInitializationForTests()
    await initializeMemoryDatabase()
    await userPreferencesRepository.clearByOwner(FROM)
    await userPreferencesRepository.clearByOwner(TO)
  })

  it('仅源有 → 迁入目标', async () => {
    await userPreferencesRepository.put(alive({ id: ID_A, ownerId: FROM, text: 'from only' }))
    await userPreferencesRepository.remapOwnerId(FROM, TO)
    expect(await userPreferencesRepository.listByOwner(FROM)).toEqual([])
    const toRows = await userPreferencesRepository.listByOwner(TO)
    expect(toRows).toHaveLength(1)
    expect(toRows[0]!.text).toBe('from only')
  })

  it('仅目标有 → 源空不动目标', async () => {
    await userPreferencesRepository.put(alive({ id: ID_B, ownerId: TO, text: 'to only' }))
    const n = await userPreferencesRepository.remapOwnerId(FROM, TO)
    expect(n).toBe(0)
    expect((await userPreferencesRepository.listByOwner(TO))[0]!.text).toBe('to only')
  })

  it('双边同文 → 较新 updatedAt 收敛', async () => {
    await userPreferencesRepository.put(
      alive({
        id: ID_A,
        ownerId: FROM,
        text: 'same',
        updatedAt: '2026-06-01T00:00:00.000Z'
      })
    )
    await userPreferencesRepository.put(
      alive({
        id: ID_B,
        ownerId: TO,
        text: 'same',
        updatedAt: '2026-01-01T00:00:00.000Z'
      })
    )
    await userPreferencesRepository.remapOwnerId(FROM, TO)
    const toRows = await userPreferencesRepository.listByOwner(TO)
    expect(toRows).toHaveLength(1)
    expect(toRows[0]!.updatedAt).toBe('2026-06-01T00:00:00.000Z')
    expect(await userPreferencesRepository.listByOwner(FROM, { includeDeleted: true })).toEqual([])
  })

  it('双边异文 → 并集合并', async () => {
    await userPreferencesRepository.put(alive({ id: ID_A, ownerId: FROM, text: 'from side' }))
    await userPreferencesRepository.put(alive({ id: ID_B, ownerId: TO, text: 'to side' }))
    await userPreferencesRepository.remapOwnerId(FROM, TO)
    const text = (await userPreferencesRepository.listByOwner(TO))[0]!.text
    expect(text).toContain('to side')
    expect(text).toContain('from side')
  })

  it('合并超限 → 抛错且目标原文保留', async () => {
    const longA = 'a'.repeat(USER_PREFERENCE_TEXT_MAX - 5)
    const longB = 'b'.repeat(20)
    await userPreferencesRepository.put(alive({ id: ID_A, ownerId: FROM, text: longA }))
    await userPreferencesRepository.put(alive({ id: ID_B, ownerId: TO, text: longB }))
    await expect(userPreferencesRepository.remapOwnerId(FROM, TO)).rejects.toBeInstanceOf(
      UserPreferenceLimitError
    )
    expect((await userPreferencesRepository.listByOwner(TO))[0]!.text).toBe(longB)
  })

  it('源墓碑较新 → 目标转墓碑', async () => {
    await userPreferencesRepository.put(
      alive({
        id: ID_A,
        ownerId: FROM,
        text: '',
        updatedAt: '2026-08-01T00:00:00.000Z',
        deletedAt: '2026-08-01T00:00:00.000Z'
      })
    )
    await userPreferencesRepository.put(
      alive({
        id: ID_B,
        ownerId: TO,
        text: 'still alive',
        updatedAt: '2026-01-01T00:00:00.000Z'
      })
    )
    await userPreferencesRepository.remapOwnerId(FROM, TO)
    const listed = await userPreferencesRepository.listByOwner(TO)
    expect(listed).toEqual([])
    const tombs = await userPreferencesRepository.listByOwner(TO, { includeDeleted: true })
    expect(tombs).toHaveLength(1)
    expect(tombs[0]!.deletedAt).toBeTruthy()
  })

  it('listByOwner 默认排除墓碑；count 不计墓碑', async () => {
    await userPreferencesRepository.put(alive({ id: ID_A, ownerId: TO, text: 'alive text' }))
    await userPreferencesRepository.deleteById(TO, ID_A)
    expect(await userPreferencesRepository.listByOwner(TO)).toEqual([])
    expect(await userPreferencesRepository.countByOwner(TO)).toBe(0)
    expect((await userPreferencesRepository.listByOwner(TO, { includeDeleted: true })).length).toBe(
      1
    )
  })

  it('purge clearByOwner 硬清含墓碑', async () => {
    await userPreferencesRepository.put(alive({ id: ID_A, ownerId: TO, text: 'x' }))
    await userPreferencesRepository.deleteById(TO, ID_A)
    expect(await userPreferencesRepository.clearByOwner(TO)).toBe(1)
    expect(await userPreferencesRepository.listByOwner(TO, { includeDeleted: true })).toEqual([])
  })
})
