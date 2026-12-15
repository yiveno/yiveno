/**
 * Backup 导入偏好：墓碑行 Zod 可通过但须跳过；存活行可写入。
 * 用与 import-local-memory-service 相同的过滤纪律做纯函数级钉死（避免整链 mock 爆炸）。
 */

import { describe, expect, it } from 'vitest'

import { UserPreferenceRecordSchema } from '@/core/preferences/user-preference'

const OWNER = '11111111-1111-4111-8111-111111111111'
const TOMB_ID = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd'
const ALIVE_ID = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee'

/** 与 importLocalMemoryBackup 偏好环同纪律：跳过墓碑。 */
function filterPrefsForImport(
  rawList: unknown[]
): ReturnType<typeof UserPreferenceRecordSchema.parse>[] {
  const prefsToPut = []
  for (const raw of rawList) {
    const withOwner =
      typeof raw === 'object' && raw != null
        ? { ...(raw as Record<string, unknown>), ownerId: OWNER }
        : raw
    const prefParsed = UserPreferenceRecordSchema.safeParse(withOwner)
    if (!prefParsed.success) continue
    if (prefParsed.data.deletedAt != null) continue
    prefsToPut.push(prefParsed.data)
  }
  return prefsToPut
}

describe('import 偏好墓碑过滤', () => {
  it('跳过 deletedAt 行，保留存活行', () => {
    const written = filterPrefsForImport([
      {
        id: TOMB_ID,
        ownerId: OWNER,
        kind: 'statement',
        text: '',
        source: 'manual',
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-02T00:00:00.000Z',
        deletedAt: '2026-01-02T00:00:00.000Z'
      },
      {
        id: ALIVE_ID,
        ownerId: OWNER,
        kind: 'statement',
        text: 'alive preference',
        source: 'manual',
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-03T00:00:00.000Z'
      }
    ])
    expect(written).toHaveLength(1)
    expect(written[0]!.id).toBe(ALIVE_ID)
    expect(written[0]!.deletedAt).toBeUndefined()
  })
})
