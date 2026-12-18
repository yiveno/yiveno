/**
 * 纯中文 how-to / 疑问整句切分 → 主题锚可召回（非整句 topic）。
 */
import { describe, expect, it } from 'vitest'

import { createBookmarkMemoryItem } from '@/core/memory/create-memory-item'
import { recallByKeywordWithParsedClue } from '@/core/recall/orchestrate-keyword-recall'
import { parseRecallClue } from '@/core/recall/parse-recall-clue'
import { hasRecallTopicAnchor, withRecallTopic } from '@/core/recall/recall-topic'
import { mapLlmProposalToParsedClue } from '@/core/recall/understand/map-llm-proposal-to-parsed'

const NOW_MS = Date.parse('2026-12-14T00:00:00.000Z')
const OWNER = '11111111-1111-4111-8111-111111111111'
const PROFILE = '22222222-2222-4222-8222-222222222222'

function bookmark(title: string, url: string, domain: string) {
  return createBookmarkMemoryItem({
    ownerId: OWNER,
    sourceLocalProfileId: PROFILE,
    now: () => '2026-12-01T10:00:00.000Z',
    payload: { title, url, domain }
  })
}

function poolHitTitles(result: ReturnType<typeof recallByKeywordWithParsedClue>): string[] {
  const items = [
    ...(result.topPick ? [result.topPick.item] : []),
    ...result.alsoPossible.map(match => match.item)
  ]
  return items.map(item =>
    item.type === 'bookmark' ? item.payload.title : (item.clues.title ?? '')
  )
}

describe('纯中文 how-to 切分 · 召回', () => {
  const vault = [
    bookmark(
      'How to set a status and pause notifications',
      'https://slack.com/help/articles/set-status',
      'slack.com'
    ),
    bookmark('怎么设状态暂停通知', 'https://example.com/help/pause-zh', 'example.com'),
    bookmark('黎曼猜想入门', 'https://example.com/riemann', 'example.com'),
    bookmark('辩证法真的是诡辩吗', 'https://www.youtube.com/watch?v=d1', 'youtube.com'),
    bookmark('论文中心句写法', 'https://example.com/thesis', 'example.com'),
    bookmark('逻辑学怎么思考', 'https://example.com/logic', 'example.com'),
    bookmark(
      'APA Formatting and Style Guide',
      'https://owl.purdue.edu/owl/research',
      'owl.purdue.edu'
    )
  ]

  it.each([
    ['怎么设状态暂停通知', '怎么设状态暂停通知'],
    ['黎曼猜想怎么解决', '黎曼猜想入门'],
    ['辩证法是诡辩吗', '辩证法真的是诡辩吗'],
    ['怎么写论文中心句', '论文中心句写法']
  ] as const)('%s → 出卡（非整句 topic）', (clue, expectedTitle) => {
    const parsed = parseRecallClue(clue, { nowMs: NOW_MS })
    expect(parsed.contentTerms).not.toEqual([clue])
    expect(hasRecallTopicAnchor(withRecallTopic(parsed))).toBe(true)

    const result = recallByKeywordWithParsedClue(vault, clue, { nowMs: NOW_MS })
    expect(result.outcome).not.toBe('no_match')
    expect(poolHitTitles(result)).toContain(expectedTitle)
  })

  it('对照不回退：E-05 / P-08 / P-04', () => {
    expect(
      recallByKeywordWithParsedClue(vault, '辩证法真的是诡辩吗', { nowMs: NOW_MS }).outcome
    ).not.toBe('no_match')
    expect(
      recallByKeywordWithParsedClue(vault, '逻辑学怎么思考', { nowMs: NOW_MS }).outcome
    ).not.toBe('no_match')
    expect(
      recallByKeywordWithParsedClue(vault, 'Slack怎么设状态暂停通知', { nowMs: NOW_MS }).outcome
    ).not.toBe('no_match')
  })

  it('真 vague → 无主题锚；不得假命中库内卡', () => {
    const vague = parseRecallClue('那个东西', { nowMs: NOW_MS })
    expect(hasRecallTopicAnchor(withRecallTopic(vague))).toBe(false)
    const result = recallByKeywordWithParsedClue(vault, '那个东西', { nowMs: NOW_MS })
    expect(result.outcome).toBe('no_match')
    expect(result.emptyKind).toBe('missing_topic')
  })

  it('NEG-05：bridge path 假命中仍诚实空', () => {
    const apa = vault.find(
      item => item.type === 'bookmark' && item.payload.domain === 'owl.purdue.edu'
    )!
    const result = recallByKeywordWithParsedClue([apa], '我收藏的讲南极科考站生活的长文', {
      nowMs: NOW_MS,
      parsed: {
        raw: '我收藏的讲南极科考站生活的长文',
        contentTerms: ['南极', '科考站', '生活'],
        bridgeTerms: ['antarctica', 'research', 'station', 'life'],
        confidence: 'medium'
      }
    })
    expect(result.outcome).toBe('no_match')
  })

  it('LLM 整句 contentTerms 落地也切分', () => {
    const clue = '黎曼猜想怎么解决'
    const parsed = mapLlmProposalToParsedClue(
      clue,
      {
        contentTerms: [clue],
        confidence: 'medium',
        intent: 'recall'
      },
      NOW_MS
    )
    expect(parsed.contentTerms).not.toContain(clue)
    expect(parsed.contentTerms).toContain('黎曼猜想')
  })
})
