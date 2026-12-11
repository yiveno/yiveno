/**
 * 编译器通道（含域名）经裁决管线：墓碑全路径拦截、域名通用词拦。
 */
import { describe, expect, it } from 'vitest'

import { compilePortraitFactsCore } from '@/core/portrait/compile-portrait-facts-core'
import { buildPortraitFactId } from '@/core/portrait/portrait-facts'
import type { PortraitTombstoneRecord } from '@/core/portrait/portrait-tombstone'
import type { MemoryNoteRecord } from '@/infrastructure/indexeddb/memory-notes-types'

const OWNER = '11111111-1111-4111-8111-111111111111'
const NOW_MS = Date.UTC(2026, 11, 11)
const NOW_ISO = new Date(NOW_MS).toISOString()

function note(text: string, topicAnchor: string[], idx: number): MemoryNoteRecord {
  return {
    id: `${OWNER}\u0000note\u0000${idx}`,
    ownerId: OWNER,
    sourceMemoryItemId: '22222222-2222-4222-8222-222222222222',
    sourceType: 'text_excerpt',
    text,
    sourceQuote: topicAnchor[0] ?? text.slice(0, 20),
    topicAnchor,
    dreamRunId: 'run',
    version: 1,
    schemaVersion: 1,
    sourceUpdatedAt: NOW_ISO,
    createdAt: NOW_ISO,
    updatedAt: NOW_ISO
  }
}

describe('compilePortraitFactsCore · 裁决管线', () => {
  it('墓碑拦截推断与域名通道', async () => {
    const tombstones: PortraitTombstoneRecord[] = [
      {
        id: buildPortraitFactId(OWNER, 'contentTerm', 'github.com'),
        ownerId: OWNER,
        slot: 'contentTerm',
        value: 'github.com',
        preferenceTextVersion: 't1',
        themeInTextAtDelete: true,
        clearedFromText: false,
        deletedAt: NOW_ISO
      },
      {
        id: buildPortraitFactId(OWNER, 'contentTerm', 'vector'),
        ownerId: OWNER,
        slot: 'contentTerm',
        value: 'vector',
        preferenceTextVersion: 't1',
        themeInTextAtDelete: true,
        clearedFromText: false,
        deletedAt: NOW_ISO
      }
    ]
    const result = await compilePortraitFactsCore({
      ownerId: OWNER,
      existing: [],
      behaviorRows: [],
      notes: [note('Discuss github.com vector retrieval', ['vector'], 0)],
      nowMs: NOW_MS,
      nowIso: NOW_ISO,
      tombstones
    })
    const values = result.upserts.map(r => r.value)
    expect(values).not.toContain('github.com')
    expect(values).not.toContain('vector')
    expect(result.stats.adjudicationSkipped).toBeGreaterThanOrEqual(2)
  })

  it('域名通道通用词不入', async () => {
    const result = await compilePortraitFactsCore({
      ownerId: OWNER,
      existing: [],
      behaviorRows: [],
      notes: [note('Only mention ai junk', ['ai'], 0)],
      nowMs: NOW_MS,
      nowIso: NOW_ISO,
      tombstones: []
    })
    expect(result.upserts.some(r => r.value === 'ai')).toBe(false)
  })

  it('亲写否定主题：夜间编译不生成对立推断', async () => {
    const result = await compilePortraitFactsCore({
      ownerId: OWNER,
      existing: [],
      behaviorRows: [],
      notes: [note('User explores React patterns', ['React'], 0)],
      nowMs: NOW_MS,
      nowIso: NOW_ISO,
      tombstones: [],
      preferenceText: "I don't like React anymore"
    })
    expect(result.upserts.some(r => r.value.toLowerCase() === 'react')).toBe(false)
    expect(
      result.adjudicationLogs.some(
        l => l.value.toLowerCase() === 'react' && l.steps.includes('user_write_denial')
      )
    ).toBe(true)
  })

  it('中文否定前缀：编译不生成对立正向推断', async () => {
    const result = await compilePortraitFactsCore({
      ownerId: OWNER,
      existing: [],
      behaviorRows: [],
      notes: [note('User explores React patterns', ['React'], 0)],
      nowMs: NOW_MS,
      nowIso: NOW_ISO,
      tombstones: [],
      preferenceText: '不关注 React，喜欢 TypeScript'
    })
    expect(result.upserts.some(r => r.value.toLowerCase() === 'react')).toBe(false)
    expect(
      result.adjudicationLogs.some(
        l => l.value.toLowerCase() === 'react' && l.steps.includes('user_write_denial')
      )
    ).toBe(true)
  })
})
