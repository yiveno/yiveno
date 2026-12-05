import { describe, expect, it } from 'vitest'

import { buildLocalMemoryBackupEnvelope } from '@/core/memory/build-local-memory-envelope'
import { LOCAL_MEMORY_BACKUP_FORMAT_VERSION } from '@/core/memory/parse-local-memory-export'

describe('buildLocalMemoryBackupEnvelope', () => {
  it('写出 formatVersion / ownerId / L3 字段', () => {
    const envelope = buildLocalMemoryBackupEnvelope({
      ownerId: 'owner-1',
      items: [{ id: 'a' }],
      memoryNotes: [{ id: 'n' }],
      memoryNotesMeta: { ownerId: 'owner-1' },
      exportedAt: '2026-12-05T00:00:00.000Z'
    })
    expect(envelope).toEqual({
      formatVersion: LOCAL_MEMORY_BACKUP_FORMAT_VERSION,
      exportedAt: '2026-12-05T00:00:00.000Z',
      ownerId: 'owner-1',
      items: [{ id: 'a' }],
      memoryNotes: [{ id: 'n' }],
      memoryNotesMeta: { ownerId: 'owner-1' }
    })
  })

  it('多源才附 sourceOwnerIds；单源省略', () => {
    const single = buildLocalMemoryBackupEnvelope({
      ownerId: 'a',
      items: [],
      sourceOwnerIds: ['a'],
      exportedAt: '2026-12-05T00:00:00.000Z'
    })
    expect(single.sourceOwnerIds).toBeUndefined()

    const multi = buildLocalMemoryBackupEnvelope({
      ownerId: 'a',
      items: [],
      sourceOwnerIds: ['a', 'b'],
      exportedAt: '2026-12-05T00:00:00.000Z'
    })
    expect(multi.sourceOwnerIds).toEqual(['a', 'b'])
  })
})
