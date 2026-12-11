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

  it('可选写入 tombstone / 否定证据；行为域名无 url', () => {
    const envelope = buildLocalMemoryBackupEnvelope({
      ownerId: 'owner-1',
      items: [],
      portraitTombstones: [{ id: 't1' }],
      portraitDenialEvidence: [{ themeSurface: 'spam', source: 'preference_text' }],
      behaviorDomainSummaries: [{ domain: 'example.com', visitCount: 1, lastVisitTime: 1 }],
      exportedAt: '2026-12-12T00:00:00.000Z'
    })
    expect(envelope.portraitTombstones).toEqual([{ id: 't1' }])
    expect(envelope.portraitDenialEvidence).toHaveLength(1)
    expect(envelope.behaviorDomainSummaries).toEqual([
      { domain: 'example.com', visitCount: 1, lastVisitTime: 1 }
    ])
    expect(JSON.stringify(envelope.behaviorDomainSummaries)).not.toContain('http')
  })
})
