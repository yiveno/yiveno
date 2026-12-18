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
    },
    ...(input.tags ? { clues: { tags: input.tags } } : {})
  })
  return { ...item, id: input.id }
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
  const zhPhilosophy = bookmark({
    id: 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeffff',
    title: '哲学论证是不是抬杠',
    url: 'https://www.youtube.com/watch?v=phil-zh',
    domain: 'www.youtube.com'
  })
  const enMathWithZh = bookmark({
    id: 'bbbbbbbb-cccc-4ddd-8eee-ffffaaaaaaaa',
    title: 'Linear Algebra 数学 Visualization',
    url: 'https://www.youtube.com/watch?v=math-en',
    domain: 'www.youtube.com'
  })
  const iqiyiMarvel = bookmark({
    id: 'cccccccc-dddd-4eee-8fff-aaaabbbbcccc',
    title: '漫威 复仇者联盟',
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

  it('LLM 英文-only content 无 bridge：仍并入线索表面中文主题，中文标题出卡', () => {
    const clue = '想看漫威电影'
    const parsed = mapLlmProposalToParsedClue(
      clue,
      {
        intent: 'recall',
        objectTypes: ['video'],
        contentTerms: ['marvel'],
        bridgeTerms: [],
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

  it('负例：假 cognate 单桥接仍诚实空', () => {
    const blackout = bookmark({
      id: 'eeeeeeee-ffff-4aaa-8bbb-ccccccccdddd',
      title: 'PTO blackout dates',
      url: 'https://www.youtube.com/watch?v=hr01',
      domain: 'www.youtube.com'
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
