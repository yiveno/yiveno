/**
 * Backup 导入偏好：墓碑行 Zod 可通过但须跳过；存活行可写入。
 * 直接测生产纯函数 parseAlivePreferenceForImport（与 importLocalMemoryBackup 共用）。
 */

import { describe, expect, it } from 'vitest'

import { parseAlivePreferenceForImport } from '@/application/capture/import-local-memory-service'

const OWNER = '11111111-1111-4111-8111-111111111111'
const TOMB_ID = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd'
const ALIVE_ID = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee'

describe('import 偏好墓碑过滤', () => {
  it('跳过 deletedAt 行，保留存活行', () => {
    const tomb = parseAlivePreferenceForImport(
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
      OWNER
    )
    const alive = parseAlivePreferenceForImport(
      {
        id: ALIVE_ID,
        ownerId: OWNER,
        kind: 'statement',
        text: 'alive preference',
        source: 'manual',
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-03T00:00:00.000Z'
      },
      OWNER
    )
    expect(tomb).toBeNull()
    expect(alive).not.toBeNull()
    expect(alive!.id).toBe(ALIVE_ID)
    expect(alive!.deletedAt).toBeUndefined()
  })
})
