/**
 * 意外输入批 2A：类型锚不蒸发 + 类型硬门 + 弱匹配诚实呈现探针。
 */
import { describe, expect, it } from 'vitest'

import { createTextExcerptMemoryItem } from '@/core/memory/create-memory-item'
import type { MemoryItem } from '@/core/memory/memory-item'
import {
  enrichEmptyRecallResult,
  hasStrongRecallConstraints
} from '@/core/recall/enrich-empty-recall-result'
import { recallUnderstandingEchoSourceFromParsed } from '@/core/recall/format-recall-understanding-echo'
import {
  filterMatchesByTypeAnchor,
  memoryItemMatchesObjectType,
  recallByKeywordWithParsedClue,
  shouldApplyTypeHardGate
} from '@/core/recall/orchestrate-keyword-recall'
import { parseRecallClue } from '@/core/recall/parse-recall-clue'
import { withTypeAnchor } from '@/core/recall/type-anchor'

const NOW_MS = Date.parse('2026-12-14T00:00:00.000Z')
const OWNER = '11111111-1111-4111-8111-111111111111'
const PROFILE = '22222222-2222-4222-8222-222222222222'

function excerpt(input: {
  id: string
  title: string
  text: string
  tags?: string[]
  createdAt?: string
}): MemoryItem {
  const createdAt = input.createdAt ?? '2026-12-01T10:00:00.000Z'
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

describe('typeAnchor · 解析不蒸发', () => {
  it('帮我找一个缓解心情的歌 → typeAnchor=song；状态/调性词从 contentTerms 剥离', () => {
    const parsed = parseRecallClue('帮我找一个缓解心情的歌', { nowMs: NOW_MS })
    expect(parsed.typeAnchor).toBe('song')
    expect(parsed.objectTypes).toEqual(['song'])
    // 心情/缓解属状态闭集 → 不进硬佐证；理解成不展示垃圾状态词
    expect(parsed.contentTerms).toEqual([])
    expect(parsed.contentTerms.every(term => !term.includes('一个'))).toBe(true)
    const echo = recallUnderstandingEchoSourceFromParsed(parsed)
    expect(echo?.objectTypes).toContain('song')
    expect(echo?.contentTerms).toEqual([])
  })

  it('找个视频 / 找篇文章 → 类型锚透传', () => {
    expect(parseRecallClue('找个视频', { nowMs: NOW_MS }).typeAnchor).toBe('video')
    expect(parseRecallClue('找篇文章', { nowMs: NOW_MS }).typeAnchor).toBe('article')
  })

  it('歌颂 不误钉 song', () => {
    const parsed = parseRecallClue('帮我找关于歌颂的文章', { nowMs: NOW_MS })
    expect(parsed.typeAnchor).not.toBe('song')
    expect(parsed.objectTypes ?? []).not.toContain('song')
  })

  it('无类型线索不产 typeAnchor', () => {
    const parsed = parseRecallClue('that xenon retention note', { nowMs: NOW_MS })
    expect(parsed.typeAnchor).toBeUndefined()
    expect(withTypeAnchor(parsed).typeAnchor).toBeUndefined()
  })
})

describe('typeAnchor · 硬门过滤', () => {
  const neuro = excerpt({
    id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    title: '神经压迫与缓解',
    text: '心情不好时神经压迫的缓解办法',
    tags: ['article']
  })
  const song = excerpt({
    id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
    title: '缓解心情的歌单',
    text: '一首缓解心情的歌 · calm mood song',
    tags: ['song']
  })
  const video = excerpt({
    id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
    title: 'How to stretch',
    text: 'video tutorial for relief',
    tags: ['video']
  })

  it('证据规则：tags slug / 正文类型词面命中', () => {
    expect(memoryItemMatchesObjectType(song, 'song')).toBe(true)
    expect(memoryItemMatchesObjectType(neuro, 'song')).toBe(false)
    expect(memoryItemMatchesObjectType(video, 'video')).toBe(true)
  })

  it('无歌曲存量 → 弃答 constrained_none；有歌曲 → 只回歌曲类', () => {
    const clue = '帮我找一个缓解心情的歌'
    const empty = recallByKeywordWithParsedClue([neuro], clue, { nowMs: NOW_MS })
    expect(empty.outcome).toBe('no_match')
    expect(empty.emptyKind).toBe('constrained_none')
    expect(empty.parsed?.typeAnchor).toBe('song')

    const enriched = enrichEmptyRecallResult(empty, [neuro], empty.parsed!)
    expect(enriched.emptyKind).toBe('constrained_none')
    expect(hasStrongRecallConstraints(empty.parsed!)).toBe(true)

    const withSong = recallByKeywordWithParsedClue([neuro, song, video], clue, { nowMs: NOW_MS })
    const pool = [...(withSong.topPick ? [withSong.topPick] : []), ...withSong.alsoPossible]
    expect(pool.length).toBeGreaterThan(0)
    expect(pool.every(match => memoryItemMatchesObjectType(match.item, 'song'))).toBe(true)
    expect(pool.some(match => match.item.id === neuro.id)).toBe(false)
  })

  it('找个视频 / 找篇文章 同理硬门', () => {
    const videoResult = recallByKeywordWithParsedClue(
      [neuro, song, video],
      '找个视频 about stretch',
      {
        nowMs: NOW_MS
      }
    )
    const videoPool = [
      ...(videoResult.topPick ? [videoResult.topPick] : []),
      ...videoResult.alsoPossible
    ]
    if (videoPool.length > 0) {
      expect(videoPool.every(match => memoryItemMatchesObjectType(match.item, 'video'))).toBe(true)
    }

    // song/video 带冲突 tag → 不算文章载体；库内无文章类 → 弃答
    const articleOnly = recallByKeywordWithParsedClue([song, video], '找篇文章 神经压迫', {
      nowMs: NOW_MS
    })
    expect(articleOnly.outcome).toBe('no_match')
    expect(articleOnly.parsed?.typeAnchor).toBe('article')
  })

  it('clip 不触发 video 硬门；excerpt→quote 不硬切', () => {
    expect(shouldApplyTypeHardGate('video', 'clip I noted about boredom')).toBe(false)
    expect(shouldApplyTypeHardGate('video', '找个视频 about stretch')).toBe(true)
    expect(shouldApplyTypeHardGate('quote', 'excerpt about memory')).toBe(false)
    expect(shouldApplyTypeHardGate('song', '帮我找一个缓解心情的歌')).toBe(true)
  })

  it('无 typeAnchor 线索：属性词面命中不因硬门误杀', () => {
    const result = recallByKeywordWithParsedClue([neuro], '神经压迫 缓解', { nowMs: NOW_MS })
    expect(result.outcome).not.toBe('no_match')
    expect(result.parsed?.typeAnchor).toBeUndefined()
  })

  it('filterMatchesByTypeAnchor 空锚点不改池；song 硬切', () => {
    const matches = [{ item: neuro, score: 10, matchedFields: ['title'] as string[] }]
    expect(filterMatchesByTypeAnchor(matches, undefined)).toHaveLength(1)
    expect(filterMatchesByTypeAnchor(matches, 'song', { clue: 'a song about mood' })).toHaveLength(
      0
    )
    // quote 不硬切 → 原样保留
    expect(
      filterMatchesByTypeAnchor(matches, 'quote', { clue: 'excerpt about neuro' })
    ).toHaveLength(1)
  })
})
