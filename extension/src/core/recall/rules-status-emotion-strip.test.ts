/**
 * 规则降级：状态/情绪从 contentTerms 剥离 → 类型约束邻域；精确查找不回归。
 */
import { describe, expect, it } from 'vitest'

import { createTextExcerptMemoryItem } from '@/core/memory/create-memory-item'
import type { MemoryItem } from '@/core/memory/memory-item'
import { buildRecallFramingFacts } from '@/core/recall/build-recall-framing-facts'
import { recallUnderstandingEchoSourceFromParsed } from '@/core/recall/format-recall-understanding-echo'
import {
  memoryItemMatchesObjectType,
  recallByKeywordWithParsedClue,
  shouldRecallByConstraintNeighborhood
} from '@/core/recall/orchestrate-keyword-recall'
import { parseRecallClue } from '@/core/recall/parse-recall-clue'
import { renderRecallFraming } from '@/core/recall/render-recall-framing'
import type { RecallResult } from '@/core/recall/recall-result'

const NOW_MS = Date.parse('2026-12-14T00:00:00.000Z')
const OWNER = '11111111-1111-4111-8111-111111111111'
const PROFILE = '22222222-2222-4222-8222-222222222222'

function excerpt(input: { id: string; title: string; text: string; tags?: string[] }): MemoryItem {
  const createdAt = '2026-12-01T10:00:00.000Z'
  const item = createTextExcerptMemoryItem({
    ownerId: OWNER,
    sourceLocalProfileId: PROFILE,
    now: () => createdAt,
    payload: {
      selectedText: input.text,
      sourceUrl: `https://example.com/${input.id}`,
      pageTitle: input.title,
      domain: 'example.com'
    },
    captureEntry: 'context_menu'
  })
  return {
    ...item,
    id: input.id,
    createdAt,
    updatedAt: createdAt,
    clues: {
      ...item.clues,
      title: input.title,
      textExcerpt: input.text,
      tags: [...item.clues.tags, ...(input.tags ?? [])]
    }
  }
}

const neuro = excerpt({
  id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  title: '神经压迫与缓解',
  text: '心情不好时神经压迫的缓解办法',
  tags: ['article']
})
const songA = excerpt({
  id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
  // R1b：song tag 须词面/媒体实证；裸「晴天」不足以过类型门
  title: '晴天 song',
  text: '周杰伦 晴天 song',
  tags: ['song']
})
const songB = excerpt({
  id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
  title: '安静 song',
  text: '周杰伦 安静 song',
  tags: ['song']
})

describe('规则路径 · 状态情绪剥离', () => {
  it('现在心情很差找首歌来听 → 剥状态；typeAnchor=song；进约束邻域', () => {
    const parsed = parseRecallClue('现在心情很差找首歌来听', { nowMs: NOW_MS })
    expect(parsed.typeAnchor).toBe('song')
    expect(parsed.contentTerms.some(t => /心情|很差|现在|来听/.test(t))).toBe(false)
    expect(shouldRecallByConstraintNeighborhood(parsed)).toBe(true)
    const echo = recallUnderstandingEchoSourceFromParsed(parsed)
    expect(echo?.contentTerms ?? []).toEqual([])
  })

  it('feeling sad find a song → 剥情绪；约束邻域', () => {
    const parsed = parseRecallClue('feeling sad find a song', { nowMs: NOW_MS })
    expect(parsed.typeAnchor).toBe('song')
    expect(parsed.contentTerms).toEqual([])
    expect(shouldRecallByConstraintNeighborhood(parsed)).toBe(true)
  })

  it('降级心情差找歌 → 歌曲邻域；不跨类型凑数', () => {
    const result = recallByKeywordWithParsedClue([neuro, songA, songB], '现在心情很差找首歌来听', {
      nowMs: NOW_MS
    })
    const pool = [...(result.topPick ? [result.topPick] : []), ...result.alsoPossible]
    expect(pool.length).toBeGreaterThan(0)
    expect(pool.every(m => memoryItemMatchesObjectType(m.item, 'song'))).toBe(true)
    expect(pool.some(m => m.item.id === neuro.id)).toBe(false)
    expect(pool.every(m => m.matchedFields.includes('constraint_neighborhood'))).toBe(true)
  })

  it('库无歌曲 → 诚实弃答 constrained_none', () => {
    const result = recallByKeywordWithParsedClue([neuro], '心情不好想听歌', { nowMs: NOW_MS })
    expect(result.outcome).toBe('no_match')
    expect(result.emptyKind).toBe('constrained_none')
    expect(result.parsed?.typeAnchor).toBe('song')
  })

  it('精确查找不回归：周杰伦晴天仍有内容词', () => {
    const parsed = parseRecallClue('找周杰伦的晴天', { nowMs: NOW_MS })
    expect(parsed.contentTerms.join(' ')).toMatch(/周杰伦|晴天/)
    expect(shouldRecallByConstraintNeighborhood(parsed)).toBe(false)
  })

  it('无类型状态句不乱推类型邻域', () => {
    const parsed = parseRecallClue('现在心情很差', { nowMs: NOW_MS })
    expect(parsed.typeAnchor).toBeUndefined()
    expect(parsed.contentTerms.some(t => t.includes('心情'))).toBe(false)
    expect(shouldRecallByConstraintNeighborhood(parsed)).toBe(false)
  })
})

describe('规则路径 · 配额降级 framing', () => {
  it('quota_daily + rules_fallback → framing 明示契合排序暂不可用', () => {
    const keyword = recallByKeywordWithParsedClue([songA, songB], '找首歌', { nowMs: NOW_MS })
    const result: RecallResult = {
      ...keyword,
      understandSource: 'rules_fallback',
      understandErrorKind: 'quota_daily'
    }
    const facts = buildRecallFramingFacts(result)
    expect(facts?.kind).toBe('candidates')
    if (facts?.kind !== 'candidates') {
      return
    }
    expect(facts.rulesQuotaDegraded).toBe(true)
    const text = renderRecallFraming(facts, key => {
      if (key === 'framing_rules_quota_degraded') {
        return 'RULES_QUOTA_NOTE'
      }
      if (key === 'framing_p2_constraint') {
        return 'TYPE_PATH'
      }
      if (key === 'framing_p1_object_types') {
        return 'songs'
      }
      if (key === 'framing_object_song') {
        return 'songs'
      }
      if (key === 'framing_list_sep') {
        return ', '
      }
      if (key === 'framing_p4_evidence_type') {
        return 'type evidence'
      }
      if (key === 'framing_p6_all' || key === 'framing_p6_partial') {
        return 'counts'
      }
      if (key === 'framing_p3_prefix') {
        return ''
      }
      return key
    })
    expect(text).toContain('RULES_QUOTA_NOTE')
  })

  it('timeout + rules_fallback → framing 挂 rulesFallbackDegraded（非配额）', () => {
    const keyword = recallByKeywordWithParsedClue([songA, songB], '找首歌', { nowMs: NOW_MS })
    const result: RecallResult = {
      ...keyword,
      understandSource: 'rules_fallback',
      understandErrorKind: 'timeout'
    }
    const facts = buildRecallFramingFacts(result)
    expect(facts?.kind).toBe('candidates')
    if (facts?.kind !== 'candidates') {
      return
    }
    expect(facts.rulesFallbackDegraded).toBe(true)
    expect(facts.rulesQuotaDegraded).toBeUndefined()
  })

  it('在线 LLM 成功路径不挂 rulesQuotaDegraded', () => {
    const keyword = recallByKeywordWithParsedClue([songA], '找首歌', { nowMs: NOW_MS })
    const result: RecallResult = {
      ...keyword,
      understandSource: 'llm'
    }
    const facts = buildRecallFramingFacts(result)
    if (facts?.kind === 'candidates') {
      expect(facts.rulesQuotaDegraded).toBeUndefined()
    }
  })
})
