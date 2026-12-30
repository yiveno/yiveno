/**
 * R1b / recall-song-url-evidence 双判契约：
 * - 精确轴：脏 song tag / 单 tag 不过硬门；解释不虚标「符合此类型」
 * - 召回轴：有媒体实证（含 URL 路径 song/songs token）的真歌曲仍命中
 */
import { describe, expect, it } from 'vitest'

import {
  createBookmarkMemoryItem,
  createTextExcerptMemoryItem
} from '@/core/memory/create-memory-item'
import {
  memoryItemEmpiricalMediaObjectTypes,
  mergeEnrichmentIntoMemoryItem,
  scrubMemoryItemsForPersist
} from '@/core/memory/enrich-memory-clues'
import {
  filterLlmProposalObjectTypeTags,
  mergeMemoryClueEnrichment
} from '@/core/memory/merge-memory-clue-enrichment'
import { buildRecallCardProof } from '@/core/recall/build-recall-card-proof'
import { explainRecallMatch } from '@/core/recall/explain-recall-match'
import {
  memoryItemHasWeakSongTagOnly,
  memoryItemMatchesObjectType,
  recallByKeywordWithParsedClue
} from '@/core/recall/orchestrate-keyword-recall'
import { parseRecallClue } from '@/core/recall/parse-recall-clue'
import type { RecallMatch } from '@/core/recall/recall-result'
import { testTranslateEn } from '@/core/i18n/test-translate-en'

const OWNER = '11111111-1111-4111-8111-111111111111'
const PROFILE = '22222222-2222-4222-8222-222222222222'
const NOW_MS = Date.parse('2026-07-25T12:00:00.000Z')

function bookmark(input: {
  id: string
  title: string
  url: string
  tags: string[]
  summary?: string
}): ReturnType<typeof createBookmarkMemoryItem> {
  const item = createBookmarkMemoryItem({
    ownerId: OWNER,
    sourceLocalProfileId: PROFILE,
    now: () => '2026-07-25T12:00:00.000Z',
    payload: { title: input.title, url: input.url },
    clues: {
      tags: input.tags,
      ...(input.summary ? { summary: input.summary } : {})
    }
  })
  item.id = input.id
  // create 已 scrub；测试需再钉脏 tag 时在用例内覆盖
  return item
}

function rankedIds(result: { topPick: RecallMatch | null; alsoPossible: RecallMatch[] }): string[] {
  return [result.topPick?.item.id, ...result.alsoPossible.map(m => m.item.id)].filter(
    (id): id is string => Boolean(id)
  )
}

describe('R1b 精确轴 · 写/清/读', () => {
  it('LLM proposal.tags 闭集类型须与 objectType 一致，否则丢弃', () => {
    expect(filterLlmProposalObjectTypeTags(['song', 'mood'], 'article')).toEqual(['mood'])
    expect(filterLlmProposalObjectTypeTags(['song', 'mood'], 'song')).toEqual(['song', 'mood'])
    expect(filterLlmProposalObjectTypeTags(['song'], undefined)).toEqual([])

    const merged = mergeMemoryClueEnrichment({
      existing: { tags: ['bookmark'] },
      rule: { tags: [], keywords: [], entities: [] },
      proposal: {
        objectType: 'article',
        tags: ['song', 'glacier'],
        summary: 'Glacier field notes'
      }
    })
    expect(merged.tags).toContain('article')
    expect(merged.tags).toContain('glacier')
    expect(merged.tags).not.toContain('song')
  })

  it('scrub：仅 song tag 无媒体实证 → 清除；有实证保留；幂等', () => {
    const dirtyBase = bookmark({
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa4001',
      title: 'Glacier field notes',
      url: 'https://example.com/glacier',
      tags: []
    })
    const dirty = {
      ...dirtyBase,
      clues: { ...dirtyBase.clues, tags: ['song', 'bookmark', 'glacier'] }
    }
    const once = mergeEnrichmentIntoMemoryItem(dirty)
    expect(once.item.clues.tags).not.toContain('song')
    expect(once.item.clues.tags).toContain('glacier')
    const twice = mergeEnrichmentIntoMemoryItem(once.item)
    expect(twice.changed).toBe(false)
    expect(twice.item.clues.tags).not.toContain('song')

    const trueSongBase = bookmark({
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa4002',
      title: 'Apple Music - 晴天',
      url: 'https://music.apple.com/song/qingtian',
      tags: []
    })
    const trueSong = {
      ...trueSongBase,
      clues: {
        ...trueSongBase.clues,
        tags: ['song', 'bookmark'],
        summary: '听歌曲目页：晴天，周杰伦'
      }
    }
    const kept = mergeEnrichmentIntoMemoryItem(trueSong)
    expect(kept.item.clues.tags).toContain('song')
    expect(mergeEnrichmentIntoMemoryItem(kept.item).changed).toBe(false)
  })

  it('读侧：单 song tag 不单独过硬门；弱 tag 可识别', () => {
    const dirty = bookmark({
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa4003',
      title: 'Glacier field notes',
      url: 'https://example.com/glacier-notes',
      tags: []
    })
    dirty.clues.tags = ['song', 'bookmark']
    expect(memoryItemMatchesObjectType(dirty, 'song')).toBe(false)
    expect(memoryItemHasWeakSongTagOnly(dirty)).toBe(true)
  })

  it('精确轴召回：脏 song tag 条目查歌曲不假命中', () => {
    const dirty = bookmark({
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa4004',
      title: 'Unrelated cooking blog',
      url: 'https://example.com/cooking',
      tags: []
    })
    dirty.clues.tags = ['song', 'bookmark']
    const clue = '找首歌'
    const parsed = parseRecallClue(clue, { nowMs: NOW_MS })
    const result = recallByKeywordWithParsedClue([dirty], clue, {
      nowMs: NOW_MS,
      parsed
    })
    expect(rankedIds(result)).not.toContain(dirty.id)
  })
})

describe('R1b 召回轴 · 真歌曲仍命中', () => {
  it('有媒体实证的真歌曲查歌曲命中，且解释如实（非虚标可并存）', () => {
    const trueSong = bookmark({
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa4005',
      title: '五月天 - 温柔',
      url: 'https://y.qq.com/n/ryqq/songDetail/wenrou',
      tags: []
    })
    trueSong.clues.tags = ['song', 'bookmark']
    trueSong.clues.summary = '听歌曲目：温柔'
    expect(memoryItemMatchesObjectType(trueSong, 'song')).toBe(true)

    const clue = '找首歌'
    const parsed = parseRecallClue(clue, { nowMs: NOW_MS })
    const result = recallByKeywordWithParsedClue([trueSong], clue, {
      nowMs: NOW_MS,
      parsed
    })
    expect(result.outcome).not.toBe('no_match')
    expect(rankedIds(result)).toContain(trueSong.id)

    const match = result.topPick ?? result.alsoPossible[0]!
    // 纯约束邻域过门 → 允许类型解释
    expect(match.matchedFields).toContain('constraint_neighborhood')
    const explained = explainRecallMatch(
      {
        clue,
        matchedFields: match.matchedFields,
        item: match.item
      },
      testTranslateEn
    )
    expect(explained.reasonLine).toContain('Fits this type')
  })
})

describe('R1b 精确轴 · 解释不虚标', () => {
  it('内容词过门时即使 matchedFields 混入 constraint_neighborhood 也不主述「符合此类型」', () => {
    const item = bookmark({
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa4006',
      title: 'React concurrent rendering notes',
      url: 'https://example.com/react',
      tags: ['article', 'bookmark']
    })
    const match: RecallMatch = {
      item,
      score: 40,
      matchedFields: ['title', 'constraint_neighborhood']
    }
    const explained = explainRecallMatch(
      {
        clue: 'React notes',
        matchedFields: match.matchedFields,
        item
      },
      testTranslateEn
    )
    expect(explained.reasonLine.toLowerCase()).not.toContain('fits this type')
    expect(explained.secondary ?? '').not.toMatch(/type match/i)

    const proof = buildRecallCardProof(match, testTranslateEn)
    const constraintLine = proof.matchLines.find(line => line.dimension === 'constraint')
    expect(constraintLine).toBeUndefined()
  })

  it('云 pull scrub 仿真：脏 song 不复活', () => {
    const remote = bookmark({
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa4007',
      title: 'Shipping tracking update',
      url: 'https://shop.example.com/orders/1',
      tags: []
    })
    remote.clues.tags = ['song', 'bookmark']
    const [persisted] = scrubMemoryItemsForPersist([remote])
    expect(persisted?.clues.tags).not.toContain('song')
  })
})

describe('recall-song-url-evidence · URL 路径形态实证', () => {
  const SNAPSHOT_TITLE =
    '但愿人长久 - 王菲 - QQ音乐-千万正版音乐海量无损曲库新歌热歌天天畅听的高品质音乐平台！'

  function snapshotBookmark(input: { id: string; url: string; tags?: string[] }) {
    const item = bookmark({
      id: input.id,
      title: SNAPSHOT_TITLE,
      url: input.url,
      tags: []
    })
    item.clues.tags = input.tags ?? ['song', 'bookmark']
    item.clues.summary = undefined
    item.clues.note = undefined
    return item
  }

  it('快照形态书签：songDetail 路径 → 实证/ scrub / 硬门 / 召回均成立', () => {
    const item = snapshotBookmark({
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa4010',
      url: 'https://y.qq.com/n/ryqq_v2/songDetail/002Hn2QM1xcdc6'
    })
    expect(memoryItemEmpiricalMediaObjectTypes(item).has('song')).toBe(true)
    const scrubbed = mergeEnrichmentIntoMemoryItem(item)
    expect(scrubbed.item.clues.tags).toContain('song')
    expect(memoryItemMatchesObjectType(item, 'song')).toBe(true)

    const clue = '找首歌'
    const parsed = parseRecallClue(clue, { nowMs: NOW_MS })
    const result = recallByKeywordWithParsedClue([item], clue, { nowMs: NOW_MS, parsed })
    expect(result.outcome).not.toBe('no_match')
    expect(rankedIds(result)).toContain(item.id)
  })

  it('换域名同形态：非音乐站 host 仍判 song（无 host 名单）', () => {
    for (const url of [
      'https://example.com/song/abc123',
      'https://example.org/n/ryqq_v2/songDetail/xyz'
    ]) {
      const item = snapshotBookmark({
        id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa4011',
        url
      })
      expect(memoryItemEmpiricalMediaObjectTypes(item).has('song')).toBe(true)
      expect(mergeEnrichmentIntoMemoryItem(item).item.clues.tags).toContain('song')
      expect(memoryItemMatchesObjectType(item, 'song')).toBe(true)
    }
  })

  it('摘录形态：sourceUrl 为 songDetail、summary 空 → song 实证成立', () => {
    const item = createTextExcerptMemoryItem({
      ownerId: OWNER,
      sourceLocalProfileId: PROFILE,
      payload: {
        selectedText: '摘录正文不提曲目。',
        sourceUrl: 'https://example.com/n/ryqq_v2/songDetail/002Hn2QM1xcdc6',
        pageTitle: '无关页面标题'
      },
      clues: { tags: ['song'] },
      captureEntry: 'context_menu'
    })
    item.id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa4012'
    item.clues.summary = undefined
    item.clues.note = undefined
    // create 路径 dropSongTags：URL 实证应保住 song
    expect(item.clues.tags.map(t => t.toLowerCase())).toContain('song')
    expect(memoryItemEmpiricalMediaObjectTypes(item).has('song')).toBe(true)
    expect(mergeEnrichmentIntoMemoryItem(item).item.clues.tags).toContain('song')
    expect(memoryItemMatchesObjectType(item, 'song')).toBe(true)
  })

  it('精确轴：脏 tag 烹饪博客仍 scrub 清 song、不过门、不召回', () => {
    const dirty = bookmark({
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa4013',
      title: 'Unrelated cooking blog',
      url: 'https://example.com/cooking',
      tags: []
    })
    dirty.clues.tags = ['song', 'bookmark']
    expect(memoryItemEmpiricalMediaObjectTypes(dirty).has('song')).toBe(false)
    expect(mergeEnrichmentIntoMemoryItem(dirty).item.clues.tags).not.toContain('song')
    expect(memoryItemMatchesObjectType(dirty, 'song')).toBe(false)
    const clue = '找首歌'
    const parsed = parseRecallClue(clue, { nowMs: NOW_MS })
    const result = recallByKeywordWithParsedClue([dirty], clue, { nowMs: NOW_MS, parsed })
    expect(rankedIds(result)).not.toContain(dirty.id)
  })

  it('URL 子串负例：songwriter / mysong 不判实证、scrub 清 tag', () => {
    for (const url of [
      'https://example.com/songwriter/interview',
      'https://example.com/blog/mysong-story'
    ]) {
      const item = bookmark({
        id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa4014',
        title: 'Unrelated cooking blog',
        url,
        tags: []
      })
      item.clues.tags = ['song', 'bookmark']
      expect(memoryItemEmpiricalMediaObjectTypes(item).has('song')).toBe(false)
      expect(mergeEnrichmentIntoMemoryItem(item).item.clues.tags).not.toContain('song')
    }
  })

  it('query/hash 负例：?id=songDetail 与 #song 不判实证', () => {
    for (const url of [
      'https://example.com/article?id=songDetail',
      'https://example.com/page#song'
    ]) {
      const item = bookmark({
        id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa4015',
        title: 'Unrelated cooking blog',
        url,
        tags: []
      })
      item.clues.tags = ['song', 'bookmark']
      expect(memoryItemEmpiricalMediaObjectTypes(item).has('song')).toBe(false)
      expect(mergeEnrichmentIntoMemoryItem(item).item.clues.tags).not.toContain('song')
    }
  })

  it('已知取舍：song-history 路径段拆出独立 song token → 判实证成立', () => {
    const item = bookmark({
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa4016',
      title: 'Unrelated cooking blog',
      url: 'https://example.com/song-history/archive',
      tags: []
    })
    item.clues.tags = ['song', 'bookmark']
    expect(memoryItemEmpiricalMediaObjectTypes(item).has('song')).toBe(true)
    expect(mergeEnrichmentIntoMemoryItem(item).item.clues.tags).toContain('song')
  })
})
