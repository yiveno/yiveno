import { describe, expect, it } from 'vitest'

import { applyLlmFitRerankToResult } from '@/core/recall/adjudicate/apply-llm-adjudication'
import { buildLlmFitRerankSystemPrompt } from '@/core/recall/adjudicate/build-llm-adjudicate-prompt'
import { validateFitRerank } from '@/core/recall/adjudicate/validate-adjudication'
import { createBookmarkMemoryItem } from '@/core/memory/create-memory-item'
import type { RecallMatch, RecallResult } from '@/core/recall/recall-result'

const OWNER = '00000000-0000-4000-8000-000000000001'
const PROFILE = '00000000-0000-4000-8000-000000000002'

function match(title: string, url: string): RecallMatch {
  return {
    item: createBookmarkMemoryItem({
      ownerId: OWNER,
      sourceLocalProfileId: PROFILE,
      payload: { title, url, domain: new URL(url).hostname }
    }),
    score: 10,
    matchedFields: ['title']
  }
}

describe('validateFitRerank / applyLlmFitRerankToResult', () => {
  it('orderedIds 全集一致 → ok', () => {
    const result = validateFitRerank(
      {
        orderedIds: ['b', 'a'],
        fitVerdict: 'has_fit',
        evidence: [{ id: 'b', reason: 'Quieter tone.' }]
      },
      ['a', 'b']
    )
    expect(result.ok).toBe(true)
    if (result.ok) {
      expect(result.value.mode).toBe('fit')
      expect(result.value.orderedIds).toEqual(['b', 'a'])
    }
  })

  it('缺 id → fail', () => {
    const result = validateFitRerank({ orderedIds: ['a'], fitVerdict: 'has_fit', evidence: [] }, [
      'a',
      'b'
    ])
    expect(result.ok).toBe(false)
  })

  it('冲突降尾不消失；all_conflict 仍保留邻域', () => {
    const calm = match('Quiet piano', 'https://example.com/calm')
    const party = match('Upbeat dance anthem', 'https://example.com/party')
    const prior: RecallResult = {
      outcome: 'top_pick',
      topPick: party,
      alsoPossible: [calm],
      totalRankedCount: 2,
      clue: '心情差找歌'
    }
    const next = applyLlmFitRerankToResult(prior, [party, calm], {
      mode: 'fit',
      orderedIds: [calm.item.id, party.item.id],
      fitVerdict: 'all_conflict',
      evidence: [
        { id: calm.item.id, reason: 'Still calmer than party.' },
        { id: party.item.id, reason: 'Upbeat title conflicts.' }
      ]
    })
    expect(next.fitRerankVerdict).toBe('all_conflict')
    expect(next.topPick?.item.id).toBe(calm.item.id)
    expect(next.alsoPossible.map(m => m.item.id)).toEqual([party.item.id])
    expect(next.totalRankedCount).toBe(2)
  })

  it('fit system prompt 含不藏卡与有序规则', () => {
    const system = buildLlmFitRerankSystemPrompt()
    expect(system).toContain('situational-fit ranker')
    expect(system).toContain('demote tone/situation conflicts toward the end')
    expect(system).toContain('Never hide candidates')
  })
})
