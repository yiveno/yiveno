/**
 * 视频泛找（类型+主题、无平台实体词）：标题含主题词须进池交付。
 * 三形态：中文主题在中文标题 / 英文标题 / 平台电影标题。
 */
import { describe, expect, it } from 'vitest'

import { createBookmarkMemoryItem } from '@/core/memory/create-memory-item'
import type { MemoryItem } from '@/core/memory/memory-item'
import {
  memoryItemMatchesObjectType,
  recallByKeywordWithParsedClue
} from '@/core/recall/orchestrate-keyword-recall'
import { normalizeRecallText } from '@/core/recall/keyword-filter'
import { parseRecallClue } from '@/core/recall/parse-recall-clue'
import { mapLlmProposalToParsedClue } from '@/core/recall/understand/map-llm-proposal-to-parsed'

const NOW_MS = Date.parse('2026-12-01T10:00:00.000Z')
const OWNER = '11111111-1111-4111-8111-111111111111'
const PROFILE = '22222222-2222-4222-8222-222222222222'

function bookmark(input: {
  id: string
  title: string
  url: string
  domain: string
  tags?: string[]
}): MemoryItem {
  const item = createBookmarkMemoryItem({
    ownerId: OWNER,
    sourceLocalProfileId: PROFILE,
    now: () => '2026-12-01T10:00:00.000Z',
    payload: {
      title: input.title,
      url: input.url,
      domain: input.domain
    }
  })
  return {
    ...item,
    id: input.id,
    clues: { ...item.clues, title: input.title, tags: input.tags ?? [] }
  }
}

function bookmarkTitle(item: MemoryItem): string {
  return item.type === 'bookmark' ? item.payload.title : (item.clues.title ?? '')
}

function poolTitles(result: ReturnType<typeof recallByKeywordWithParsedClue>): string[] {
  return [
    ...(result.topPick ? [result.topPick.item] : []),
    ...result.alsoPossible.map(match => match.item)
  ].map(bookmarkTitle)
}

describe('视频泛找 · 标题含主题词须进池（三形态）', () => {
  // 类型证据走内容（tag / 标题词面）；host 不作硬门
  const zhPhilosophy = bookmark({
    id: 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeffff',
    title: '哲学论证是不是抬杠',
    url: 'https://www.youtube.com/watch?v=phil-zh',
    domain: 'www.youtube.com',
    tags: ['video']
  })
  const enMathWithZh = bookmark({
    id: 'bbbbbbbb-cccc-4ddd-8eee-ffffaaaaaaaa',
    title: 'Linear Algebra 数学 Visualization',
    url: 'https://www.youtube.com/watch?v=math-en',
    domain: 'www.youtube.com',
    tags: ['video']
  })
  const iqiyiMarvel = bookmark({
    id: 'cccccccc-dddd-4eee-8fff-aaaabbbbcccc',
    title: '漫威 复仇者联盟 电影',
    url: 'https://www.iqiyi.com/v_marvel.html',
    domain: 'www.iqiyi.com'
  })
  const songBm = bookmark({
    id: 'dddddddd-eeee-4fff-8aaa-bbbbbbbbcccc',
    title: '漫威主题曲',
    url: 'https://music.163.com/song?id=42',
    domain: 'music.163.com',
    tags: ['song']
  })
  const vault = [zhPhilosophy, enMathWithZh, iqiyiMarvel, songBm]

  it('形态1 · 中文主题在中文标题：规则路径「讲…的视频」出卡', () => {
    const clue = '讲哲学论证是不是抬杠的视频'
    const parsed = parseRecallClue(clue, { nowMs: NOW_MS })
    expect(parsed.typeAnchor).toBe('video')
    // 框前缀剥净后主题须能对上标题子串（禁止整块「讲哲学论证」）
    const zhTitle = bookmarkTitle(zhPhilosophy)
    expect(parsed.contentTerms.some(term => zhTitle.includes(term))).toBe(true)

    const result = recallByKeywordWithParsedClue(vault, clue, { nowMs: NOW_MS, parsed })
    expect(result.outcome).not.toBe('no_match')
    expect(poolTitles(result)).toContain(zhTitle)
    expect(poolTitles(result)).not.toContain(bookmarkTitle(songBm))
  })

  it('形态2 · 中文主题在英文标题：规则路径「讲数学的视频」出卡', () => {
    const clue = '找个讲数学的视频看看'
    const parsed = parseRecallClue(clue, { nowMs: NOW_MS })
    expect(parsed.typeAnchor).toBe('video')
    expect(parsed.contentTerms).toContain('数学')
    expect(parsed.contentTerms.some(term => term.includes('讲数学'))).toBe(false)

    const result = recallByKeywordWithParsedClue(vault, clue, { nowMs: NOW_MS, parsed })
    expect(result.outcome).not.toBe('no_match')
    expect(poolTitles(result)).toContain(bookmarkTitle(enMathWithZh))
  })

  it('形态3 · 平台电影标题：规则路径「想看漫威电影」出卡；歌曲不污染', () => {
    const clue = '想看漫威电影'
    const parsed = parseRecallClue(clue, { nowMs: NOW_MS })
    expect(parsed.typeAnchor).toBe('video')
    expect(parsed.contentTerms).toContain('漫威')
    expect(parsed.contentTerms.some(term => term.includes('想看'))).toBe(false)

    const result = recallByKeywordWithParsedClue(vault, clue, { nowMs: NOW_MS, parsed })
    const pool = [...(result.topPick ? [result.topPick] : []), ...result.alsoPossible]
    expect(result.outcome).not.toBe('no_match')
    expect(pool.some(match => match.item.id === iqiyiMarvel.id)).toBe(true)
    expect(pool.every(match => memoryItemMatchesObjectType(match.item, 'video'))).toBe(true)
    expect(pool.some(match => match.item.id === songBm.id)).toBe(false)
  })

  it('LLM 英文-only content + 线索表面中文 bridge：升 content，中文标题出卡', () => {
    const clue = '想看漫威电影'
    const parsed = mapLlmProposalToParsedClue(
      clue,
      {
        intent: 'recall',
        objectTypes: ['video'],
        contentTerms: ['marvel'],
        // 纠错十四：有拉丁 content 时不再自动并入线索表层中文；须经 bridge 升 content
        bridgeTerms: ['漫威'],
        confidence: 'high'
      },
      NOW_MS
    )
    expect(parsed.contentTerms).toEqual(expect.arrayContaining(['漫威']))

    const result = recallByKeywordWithParsedClue([iqiyiMarvel, songBm], clue, {
      nowMs: NOW_MS,
      parsed
    })
    expect(result.outcome).not.toBe('no_match')
    expect(poolTitles(result)).toContain(bookmarkTitle(iqiyiMarvel))
  })

  it('负例：假 cognate 单桥接 + 类型不命中仍诚实空', () => {
    // 类型约束 video；条目无视频证据 → 第四条不放行；单 bridge 假 cognate 不得出卡
    const blackout = bookmark({
      id: 'eeeeeeee-ffff-4aaa-8bbb-ccccccccdddd',
      title: 'PTO blackout dates',
      url: 'https://hr.example.com/pto/blackout-windows',
      domain: 'hr.example.com'
    })
    const clue = '讲黑洞信息悖论的视频'
    const parsed = mapLlmProposalToParsedClue(
      clue,
      {
        intent: 'recall',
        objectTypes: ['video'],
        contentTerms: ['黑洞'],
        bridgeTerms: ['blackout'],
        confidence: 'high'
      },
      NOW_MS
    )
    const result = recallByKeywordWithParsedClue([blackout], clue, { nowMs: NOW_MS, parsed })
    expect(result.outcome).toBe('no_match')
  })
})

describe('视频泛找 · LLM 整句/粘类型后缀须剥净后进池', () => {
  const zhPhilosophy = bookmark({
    id: 'aaaaaaaa-bbbb-4ccc-8ddd-111111111111',
    title: '哲学论证是不是抬杠',
    url: 'https://www.youtube.com/watch?v=phil-llm',
    domain: 'www.youtube.com',
    tags: ['video']
  })
  const zhMath = bookmark({
    id: 'bbbbbbbb-cccc-4ddd-8eee-222222222222',
    title: '线性代数本质 · 数学可视化',
    url: 'https://www.youtube.com/watch?v=math-llm',
    domain: 'www.youtube.com',
    tags: ['video']
  })
  const iqiyiMarvel = bookmark({
    id: 'cccccccc-dddd-4eee-8fff-333333333333',
    title: '漫威 复仇者联盟 电影',
    url: 'https://www.iqiyi.com/v_marvel_llm.html',
    domain: 'www.iqiyi.com'
  })
  const vault = [zhPhilosophy, zhMath, iqiyiMarvel]

  it.each([
    [
      'FZ-05 LLM 整句塞 contentTerms',
      '讲哲学论证是不是抬杠的视频',
      ['讲哲学论证是不是抬杠的视频'],
      zhPhilosophy.id,
      ['哲学论证', '抬杠']
    ],
    [
      'A-02 LLM 整句塞 contentTerms',
      '找个讲数学的视频看看',
      ['找个讲数学的视频看看'],
      zhMath.id,
      ['数学']
    ],
    ['A-03 LLM 整句塞 contentTerms', '想看漫威电影', ['想看漫威电影'], iqiyiMarvel.id, ['漫威']]
  ] as const)('%s → 剥净类型后缀并出卡', (_label, clue, contentTerms, hitId, expectedTerms) => {
    const parsed = mapLlmProposalToParsedClue(
      clue,
      {
        intent: 'recall',
        objectTypes: ['video'],
        contentTerms: [...contentTerms],
        bridgeTerms: [],
        confidence: 'high'
      },
      NOW_MS
    )
    expect(parsed.typeAnchor).toBe('video')
    for (const term of expectedTerms) {
      expect(parsed.contentTerms).toContain(term)
    }
    // 禁止类型/体裁词粘在主题块上（「漫威电影」「数学的视频」）；独立子体裁「电影」可保留
    expect(parsed.contentTerms.some(term => term.includes('视频'))).toBe(false)
    expect(
      parsed.contentTerms.some(
        term => term.includes('电影') && normalizeRecallText(term) !== '电影'
      )
    ).toBe(false)

    const result = recallByKeywordWithParsedClue(vault, clue, { nowMs: NOW_MS, parsed })
    const pool = [...(result.topPick ? [result.topPick] : []), ...result.alsoPossible]
    expect(result.outcome).not.toBe('no_match')
    expect(pool.some(match => match.item.id === hitId)).toBe(true)
  })

  it('真 vague 整句不发明主题锚', () => {
    const parsed = mapLlmProposalToParsedClue(
      '那个东西',
      {
        intent: 'recall',
        objectTypes: null,
        contentTerms: ['那个东西'],
        bridgeTerms: [],
        confidence: 'low'
      },
      NOW_MS
    )
    const result = recallByKeywordWithParsedClue(vault, '那个东西', { nowMs: NOW_MS, parsed })
    expect(result.outcome).toBe('no_match')
  })

  it('整段恰为单一类型词面时保留（objectTypes 丢弃后 contentTerms 不空）', () => {
    const parsed = mapLlmProposalToParsedClue(
      'find that thing',
      {
        intent: 'recall',
        // 故意塞非法类型：整字段丢弃后 contentTerms 仍须保留 poem
        objectTypes: ['poem', 'spreadsheet'] as unknown as ['poem'],
        contentTerms: ['poem'],
        bridgeTerms: [],
        confidence: 'low',
        noteHint: false
      },
      NOW_MS
    )
    expect(parsed.objectTypes).toBeUndefined()
    expect(parsed.contentTerms).toEqual(['poem'])
  })
})
