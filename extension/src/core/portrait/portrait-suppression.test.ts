import { describe, expect, it } from 'vitest'

import { compilePortraitFactsCore } from '@/core/portrait/compile-portrait-facts-core'
import {
  buildPortraitSuppressionKey,
  isPortraitInferenceSuppressed,
  type PortraitSuppressionRule
} from '@/core/portrait/portrait-suppression'
import type { MemoryNoteRecord } from '@/infrastructure/indexeddb/memory-notes-types'

const OWNER = '11111111-1111-4111-8111-111111111111'
const NOW_ISO = '2026-12-09T12:00:00.000Z'

describe('portrait-suppression', () => {
  it('同 value + 同 source type 判定命中', () => {
    const rules: PortraitSuppressionRule[] = [
      {
        ownerId: OWNER,
        value: 'Github.com',
        sourceType: 'inference',
        createdAt: NOW_ISO
      }
    ]
    expect(isPortraitInferenceSuppressed(rules, OWNER, 'github.com', 'inference')).toBe(true)
    expect(isPortraitInferenceSuppressed(rules, OWNER, 'github.com', 'behavior')).toBe(false)
    expect(buildPortraitSuppressionKey(OWNER, 'GitHub.com', 'inference')).toBe(
      `${OWNER}\0github.com\0inference`
    )
  })

  it('夜间编译尊重抑制：不再新建同 value 推断', async () => {
    const note = {
      id: `${OWNER}\u0000item\u00000`,
      ownerId: OWNER,
      sourceMemoryItemId: '22222222-2222-4222-8222-222222222222',
      sourceType: 'text_excerpt',
      text: 'About vector retrieval systems.',
      sourceQuote: 'vector',
      topicAnchor: ['vector'],
      dreamRunId: 'run',
      version: 1,
      schemaVersion: 1,
      sourceUpdatedAt: NOW_ISO,
      createdAt: NOW_ISO,
      updatedAt: NOW_ISO
    } satisfies MemoryNoteRecord

    const result = await compilePortraitFactsCore({
      ownerId: OWNER,
      existing: [],
      behaviorRows: [],
      notes: [note],
      nowMs: Date.parse(NOW_ISO),
      nowIso: NOW_ISO,
      suppressions: [
        {
          ownerId: OWNER,
          value: 'vector',
          sourceType: 'inference',
          createdAt: NOW_ISO
        }
      ]
    })
    expect(result.upserts.some(f => f.value === 'vector')).toBe(false)
  })
})
