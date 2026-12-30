import { describe, expect, it } from 'vitest'

import { createBookmarkMemoryItem } from '@/core/memory/create-memory-item'
import {
  extractExcludeObjectTypes,
  filterMatchesByExcludeObjectTypes,
  reconcileObjectTypesWithExclude
} from '@/core/recall/exclude-object-types'
import { mergeParsedRecallClues } from '@/core/recall/merge-recall-dialog-turn'
import {
  memoryItemMatchesObjectType,
  recallByKeywordWithParsedClue,
  shouldApplyTypeHardGate
} from '@/core/recall/orchestrate-keyword-recall'
import { parseRecallClue } from '@/core/recall/parse-recall-clue'
import { ParsedRecallClueSchema } from '@/core/recall/parse-recall-clue-types'
import type { RecallMatch } from '@/core/recall/recall-result'
import { mapLlmProposalToParsedClue } from '@/core/recall/understand/map-llm-proposal-to-parsed'

const OWNER = '11111111-1111-4111-8111-111111111111'
const PROFILE = '22222222-2222-4222-8222-222222222222'
const NOW_MS = Date.parse('2026-07-25T12:00:00.000Z')

function bookmark(input: {
  id: string
  title: string
  url: string
  tags: string[]
}): ReturnType<typeof createBookmarkMemoryItem> {
  const item = createBookmarkMemoryItem({
    ownerId: OWNER,
    sourceLocalProfileId: PROFILE,
    now: () => '2026-07-25T12:00:00.000Z',
    payload: { title: input.title, url: input.url }
  })
  item.id = input.id
  item.clues.tags = input.tags
  return item
}

function rankedIds(result: { topPick: RecallMatch | null; alsoPossible: RecallMatch[] }): string[] {
  return [result.topPick?.item.id, ...result.alsoPossible.map(m => m.item.id)].filter(
    (id): id is string => Boolean(id)
  )
}

function vaultWithVideoSongArticle() {
  const video = bookmark({
    id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa2001',
    title: 'How glaciers form — documentary',
    url: 'https://www.youtube.com/watch?v=glacier-doc',
    tags: ['video']
  })
  const song = bookmark({
    id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa2002',
    title: '温柔 - 五月天',
    url: 'https://music.example.com/track/wenrou',
    tags: ['song']
  })
  const article = bookmark({
    id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa2003',
    title: 'Glacier field notes',
    url: 'https://example.com/articles/glacier-notes',
    tags: ['article']
  })
  return { video, song, article, items: [video, song, article] }
}

describe('excludeObjectTypes · 抽取与冲突消解', () => {
  it('Zod schema 接受 excludeObjectTypes', () => {
    const parsed = ParsedRecallClueSchema.parse({
      raw: '不要视频',
      contentTerms: [],
      confidence: 'medium',
      excludeObjectTypes: ['video']
    })
    expect(parsed.excludeObjectTypes).toEqual(['video'])
  })

  it('冲突：排除优先并摘除正向锚', () => {
    const result = reconcileObjectTypesWithExclude({
      objectTypes: ['video', 'article'],
      excludeObjectTypes: ['video'],
      typeAnchor: 'video'
    })
    expect(result.objectTypes).toEqual(['article'])
    expect(result.excludeObjectTypes).toEqual(['video'])
    expect(result.typeAnchor).toBe('article')
  })

  it('否定表面覆盖：不要/别给我/not', () => {
    expect(extractExcludeObjectTypes('不要视频')).toEqual(['video'])
    expect(extractExcludeObjectTypes('别给我歌')).toEqual(['song'])
    expect(extractExcludeObjectTypes('not videos')).toEqual(['video'])
    expect(extractExcludeObjectTypes('找视频')).toEqual([])
  })
})

describe('excludeObjectTypes · 完整 parse+merge+交付链', () => {
  it.each([
    { clue: '不要视频', excluded: 'video' as const },
    { clue: '别给我歌', excluded: 'song' as const },
    { clue: 'not videos', excluded: 'video' as const }
  ])('$clue：正向不含被排除类型，交付池无该类型', ({ clue, excluded }) => {
    const parsed = parseRecallClue(clue, { nowMs: NOW_MS })
    expect(parsed.excludeObjectTypes).toEqual(expect.arrayContaining([excluded]))
    expect(parsed.objectTypes ?? []).not.toContain(excluded)
    expect(parsed.typeAnchor).not.toBe(excluded)
    if (parsed.typeAnchor) {
      expect(shouldApplyTypeHardGate(parsed.typeAnchor, clue)).toBe(true)
    } else {
      expect(shouldApplyTypeHardGate(excluded, clue)).toBe(false)
    }

    const merged = mergeParsedRecallClues(null, parsed, clue)
    expect(merged.excludeObjectTypes).toEqual(expect.arrayContaining([excluded]))
    expect(merged.objectTypes ?? []).not.toContain(excluded)
    expect(merged.typeAnchor).not.toBe(excluded)

    const { video, song, article, items } = vaultWithVideoSongArticle()
    const result = recallByKeywordWithParsedClue(items, clue, {
      nowMs: NOW_MS,
      parsed: merged
    })
    const ids = rankedIds(result)
    if (excluded === 'video') {
      expect(ids).not.toContain(video.id)
    } else {
      expect(ids).not.toContain(song.id)
    }
    // article 仅作异类型对照，不在排除集；不强求必出
    void article
  })

  it('对偶：找视频 → typeAnchor=video 硬门开启且交付含视频', () => {
    const clue = '找视频'
    const parsed = parseRecallClue(clue, { nowMs: NOW_MS })
    expect(parsed.objectTypes).toEqual(expect.arrayContaining(['video']))
    expect(parsed.typeAnchor).toBe('video')
    expect(parsed.excludeObjectTypes ?? []).toEqual([])
    expect(shouldApplyTypeHardGate('video', clue)).toBe(true)

    const { video, song, items } = vaultWithVideoSongArticle()
    const result = recallByKeywordWithParsedClue(items, clue, {
      nowMs: NOW_MS,
      parsed
    })
    const ids = rankedIds(result)
    expect(ids).toContain(video.id)
    expect(ids).not.toContain(song.id)
  })

  it('混合：不要视频，要文章 → 文章锚成立且视频剔除', () => {
    const clue = '不要视频，要文章'
    const parsed = parseRecallClue(clue, { nowMs: NOW_MS })
    expect(parsed.excludeObjectTypes).toEqual(expect.arrayContaining(['video']))
    expect(parsed.objectTypes).toEqual(expect.arrayContaining(['article']))
    expect(parsed.objectTypes ?? []).not.toContain('video')
    expect(parsed.typeAnchor).toBe('article')
    expect(shouldApplyTypeHardGate('article', clue)).toBe(true)
    expect(shouldApplyTypeHardGate('video', clue)).toBe(false)

    const merged = mergeParsedRecallClues(null, parsed, clue)
    expect(merged.typeAnchor).toBe('article')
    expect(merged.excludeObjectTypes).toEqual(expect.arrayContaining(['video']))

    const { video, article, items } = vaultWithVideoSongArticle()
    const result = recallByKeywordWithParsedClue(items, clue, {
      nowMs: NOW_MS,
      parsed: merged
    })
    const ids = rankedIds(result)
    expect(ids).not.toContain(video.id)
    expect(ids).toContain(article.id)
  })

  it('多轮 merge：prior 视频锚 + 本轮不要视频 → 排除并集、摘除正向锚', () => {
    const prior = parseRecallClue('找视频', { nowMs: NOW_MS })
    const current = parseRecallClue('不要视频', { nowMs: NOW_MS })
    const merged = mergeParsedRecallClues(prior, current, '找视频 不要视频')
    expect(merged.excludeObjectTypes).toEqual(expect.arrayContaining(['video']))
    expect(merged.objectTypes ?? []).not.toContain('video')
    expect(merged.typeAnchor).not.toBe('video')
  })

  it('LLM map：模型误提 video 时 grounding 仍摘除', () => {
    const mapped = mapLlmProposalToParsedClue(
      '不要视频',
      {
        intent: 'recall',
        objectTypes: ['video'],
        contentTerms: [],
        bridgeTerms: [],
        excludeContentTerms: []
      },
      NOW_MS
    )
    expect(mapped.excludeObjectTypes).toEqual(expect.arrayContaining(['video']))
    expect(mapped.objectTypes ?? []).not.toContain('video')
    expect(mapped.typeAnchor).not.toBe('video')
  })

  it('硬过滤：显式 tag 命中即剔除', () => {
    const { video, article } = vaultWithVideoSongArticle()
    const matches: RecallMatch[] = [
      { item: video, score: 40, matchedFields: ['title'] },
      { item: article, score: 30, matchedFields: ['title'] }
    ]
    const filtered = filterMatchesByExcludeObjectTypes(
      matches,
      ['video'],
      memoryItemMatchesObjectType
    )
    expect(filtered.map(m => m.item.id)).toEqual([article.id])
  })
})
