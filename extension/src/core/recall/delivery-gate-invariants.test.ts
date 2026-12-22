/**
 * 交付门三不变量（recall-delivery-gate-excerpt-type）：
 * ① 摘录/书签同标准；弱佐证不得 top_pick
 * ② 明确类型线索 → 交付卡全为目标类型或诚实空
 * ③ 补位后交付总数 ≤ RECALL_RESULT_PAGE_SIZE
 */
import { describe, expect, it } from 'vitest'

import {
  createBookmarkMemoryItem,
  createTextExcerptMemoryItem
} from '@/core/memory/create-memory-item'
import type { MemoryItem } from '@/core/memory/memory-item'
import { RECALL_RESULT_PAGE_SIZE, buildRecallResult } from '@/core/recall/build-recall-result'
import {
  itemCorroboratesContentTerms,
  selectDistinctiveContentTerms
} from '@/core/recall/content-term-corroboration'
import { RECALL_TOP_PICK_MIN_SCORE } from '@/core/recall/keyword-filter'
import {
  memoryItemMatchesObjectType,
  recallByKeywordWithParsedClue
} from '@/core/recall/orchestrate-keyword-recall'
import { parseRecallClue } from '@/core/recall/parse-recall-clue'
import type { RecallMatch } from '@/core/recall/recall-result'
import { applySaneFusionToResult } from '@/core/recall/sane/apply-sane-fusion-to-result'
import { SANE_FUSION_TOP_K } from '@/core/recall/sane/fuse-sane-ranking'
import { itemHasSongPlatformOrUrlEvidence } from '@/core/recall/song-type-item-evidence'

const OWNER = '11111111-1111-4111-8111-111111111111'
const PROFILE = '22222222-2222-4222-8222-222222222222'
const NOW = '2026-12-22T00:00:00.000Z'
const NOW_MS = Date.parse(NOW)

function bookmark(input: { id: string; title: string; url: string; tags?: string[] }): MemoryItem {
  const item = createBookmarkMemoryItem({
    ownerId: OWNER,
    sourceLocalProfileId: PROFILE,
    now: () => NOW,
    payload: { title: input.title, url: input.url }
  })
  return {
    ...item,
    id: input.id,
    clues: { ...item.clues, title: input.title, tags: input.tags ?? [] }
  }
}

function excerpt(input: { id: string; title: string; text: string; tags?: string[] }): MemoryItem {
  const item = createTextExcerptMemoryItem({
    ownerId: OWNER,
    sourceLocalProfileId: PROFILE,
    now: () => NOW,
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
    clues: {
      ...item.clues,
      title: input.title,
      textExcerpt: input.text,
      tags: input.tags ?? []
    }
  }
}

function rankedIds(result: { topPick: RecallMatch | null; alsoPossible: RecallMatch[] }): string[] {
  return [
    ...(result.topPick ? [result.topPick.item.id] : []),
    ...result.alsoPossible.map(m => m.item.id)
  ]
}

describe('交付门不变量① · 假命中同形态不得确定卡', () => {
  it('不存在主题 + 库内近邻长摘录仅正文单词撞中：不交付 top_pick', () => {
    // 主题「南极科考」库内无专条；长摘录偶然单点撞词，不得因正文长获确定卡
    const near = excerpt({
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa0001',
      title: 'Weekend travel notes',
      // 故意 >160 字：长正文单 content 撞中不得抬确定卡
      text: [
        'A long diary about packing lists, weather apps, museum tickets, and weekend plans. ',
        'Someone mentioned 南极 in a footnote while describing a documentary on nature channels. ',
        'The rest of the page is about grocery shopping, laundry, and unrelated hobbies only.'
      ].join('')
    })
    const matches: RecallMatch[] = [
      { item: near, score: RECALL_TOP_PICK_MIN_SCORE + 12, matchedFields: ['textExcerpt'] }
    ]
    const result = buildRecallResult('南极科考站长文', matches, {
      contentTerms: ['南极']
    })
    expect(result.outcome).not.toBe('top_pick')
    expect(result.topPick).toBeNull()
  })

  it('正例不误伤：精确标题命中仍 top_pick', () => {
    const hit = bookmark({
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa0002',
      title: 'Linear Algebra Crash Course',
      url: 'https://www.youtube.com/watch?v=exact-title-ok'
    })
    const matches: RecallMatch[] = [
      { item: hit, score: RECALL_TOP_PICK_MIN_SCORE + 10, matchedFields: ['title'] }
    ]
    const result = buildRecallResult('linear algebra video', matches, {
      contentTerms: ['linear', 'algebra']
    })
    expect(result.outcome).toBe('top_pick')
    expect(result.topPick?.item.id).toBe(hit.id)
  })
})

describe('交付门不变量② · 类型代选不得用摘录顶替', () => {
  it('歌曲 clue + 库内词面相关摘录（无歌曲证据）：诚实空，摘录不得占位', () => {
    // 正文故意不含 歌曲/音乐/song 等类型词面；仅主题词相关 → 不得靠长正文冒充 song
    const lyricNote = excerpt({
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa0010',
      title: '心情随笔',
      text: '听着五月天想起往事，其实这篇只是心情摘录。悲伤情绪与回忆，不是曲目条目。'
    })
    const sadEssay = excerpt({
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa0011',
      title: '关于悲伤',
      text: '一篇讨论悲伤情绪与失恋的长文，与曲目库无关。'
    })
    expect(memoryItemMatchesObjectType(lyricNote, 'song')).toBe(false)
    expect(memoryItemMatchesObjectType(sadEssay, 'song')).toBe(false)
    const clue = '悲伤的歌曲'
    const parsed = parseRecallClue(clue, { nowMs: NOW_MS })
    expect(parsed.typeAnchor).toBe('song')
    const result = recallByKeywordWithParsedClue([lyricNote, sadEssay], clue, {
      nowMs: NOW_MS,
      parsed
    })
    expect(rankedIds(result)).toEqual([])
    expect(result.outcome).toBe('no_match')
  })

  it('正例不误伤：歌曲真命中仍交付 song', () => {
    const song = bookmark({
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa0012',
      title: '温柔 - 五月天',
      url: 'https://music.163.com/song?id=186016',
      tags: ['song']
    })
    const noise = excerpt({
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa0013',
      title: '演唱会见闻',
      text: '昨晚听了五月天的歌，写点观后感，不是曲目条目。'
    })
    const clue = '五月天的歌'
    const parsed = parseRecallClue(clue, { nowMs: NOW_MS })
    const result = recallByKeywordWithParsedClue([song, noise], clue, {
      nowMs: NOW_MS,
      parsed
    })
    const ids = rankedIds(result)
    expect(ids.length).toBeGreaterThan(0)
    expect(ids).toContain(song.id)
    expect(ids).not.toContain(noise.id)
    for (const id of ids) {
      const item = id === song.id ? song : noise
      expect(memoryItemMatchesObjectType(item, 'song')).toBe(true)
    }
  })

  it('视频 clue：类型不符摘录不得占位', () => {
    const article = excerpt({
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa0014',
      title: '学习方法笔记',
      text: '高效学习方法视频观后整理：番茄钟、间隔重复。正文很长但条目是摘录不是视频。'
    })
    const video = bookmark({
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa0015',
      title: '学习方法精讲',
      url: 'https://www.youtube.com/watch?v=study-method',
      tags: ['video']
    })
    const clue = '学习方法视频'
    const parsed = parseRecallClue(clue, { nowMs: NOW_MS })
    expect(parsed.typeAnchor).toBe('video')
    const result = recallByKeywordWithParsedClue([article, video], clue, {
      nowMs: NOW_MS,
      parsed
    })
    const ids = rankedIds(result)
    expect(ids).not.toContain(article.id)
    if (ids.length > 0) {
      expect(ids.every(id => id === video.id || memoryItemMatchesObjectType(video, 'video'))).toBe(
        true
      )
      expect(
        ids.every(id => {
          const item = id === video.id ? video : article
          return memoryItemMatchesObjectType(item, 'video')
        })
      ).toBe(true)
    }
  })
})

describe('纠错 · 核心词缺席 + 泛词 alone 不交付', () => {
  it('负例：区分性主题词缺席、仅短泛词正文命中 → 不佐证 / 不交付', () => {
    // 机制：相对长度切出「量子计算」为核心；条目仅撞「课程」→ 泛词 alone
    const noise = excerpt({
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa0020',
      title: '逻辑思维入门笔记',
      // 正文故意只撞短泛词「课程」，不含主题核心「量子计算」
      text: '这门课程讲推理与论证，和物理前沿无关。重复课程字样便于词面命中。'
    })
    const contentTerms = ['量子计算', '课程']
    expect(selectDistinctiveContentTerms(contentTerms)).toContain('量子计算')
    expect(selectDistinctiveContentTerms(contentTerms)).not.toContain('课程')
    expect(itemCorroboratesContentTerms(noise, contentTerms)).toBe(false)
    const result = buildRecallResult(
      '量子计算课程',
      [
        {
          item: noise,
          score: RECALL_TOP_PICK_MIN_SCORE + 8,
          matchedFields: ['textExcerpt']
        }
      ],
      { contentTerms }
    )
    expect(result.outcome).toBe('no_match')
    expect(rankedIds(result)).toEqual([])
  })

  it('正例：核心词标题命中仍交付', () => {
    const hit = bookmark({
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa0021',
      title: '量子计算导论课程大纲',
      url: 'https://example.com/quantum-course'
    })
    const contentTerms = ['量子计算', '课程']
    expect(itemCorroboratesContentTerms(hit, contentTerms)).toBe(true)
    const result = buildRecallResult(
      '量子计算课程',
      [
        {
          item: hit,
          score: RECALL_TOP_PICK_MIN_SCORE + 10,
          matchedFields: ['title']
        }
      ],
      { contentTerms }
    )
    expect(result.outcome).toBe('top_pick')
    expect(result.topPick?.item.id).toBe(hit.id)
  })
})

describe('纠错 · 歌曲来源摘录按 URL 归类', () => {
  it('auto_extract 来自音乐平台页 → song 类型证据成立；纯文本摘录仍否', () => {
    const fromMusic = createTextExcerptMemoryItem({
      ownerId: OWNER,
      sourceLocalProfileId: PROFILE,
      now: () => NOW,
      payload: {
        selectedText: '温柔的歌词摘录片段',
        sourceUrl: 'https://music.163.com/song?id=186016',
        pageTitle: '温柔 - 五月天',
        domain: 'music.163.com'
      },
      captureEntry: 'context_menu'
    })
    const plain = excerpt({
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa0022',
      title: '周末随笔',
      // 避免类型词面（歌/曲/song）撞 OBJECT_TYPE_SURFACES
      text: '听了五月天的温柔，写点心情随笔，不是平台页条目。'
    })
    expect(itemHasSongPlatformOrUrlEvidence(fromMusic)).toBe(true)
    expect(memoryItemMatchesObjectType(fromMusic, 'song')).toBe(true)
    expect(memoryItemMatchesObjectType(plain, 'song')).toBe(false)
  })

  it('歌曲 clue 类型代选：音乐页摘录可进、文本摘录不得占首', () => {
    const fromMusic = createTextExcerptMemoryItem({
      ownerId: OWNER,
      sourceLocalProfileId: PROFILE,
      now: () => NOW,
      payload: {
        selectedText: '某一段温柔歌词',
        sourceUrl: 'https://music.163.com/song?id=186016',
        pageTitle: '温柔 - 五月天',
        domain: 'music.163.com'
      },
      captureEntry: 'context_menu'
    })
    const lyricNote = excerpt({
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa0023',
      title: '心情随笔',
      text: '听着五月天想起往事，其实这篇只是心情摘录。'
    })
    const clue = '五月天的歌'
    const parsed = parseRecallClue(clue, { nowMs: NOW_MS })
    const result = recallByKeywordWithParsedClue([fromMusic, lyricNote], clue, {
      nowMs: NOW_MS,
      parsed
    })
    const ids = rankedIds(result)
    expect(ids).not.toContain(lyricNote.id)
    if (ids.length > 0) {
      expect(
        ids.every(id => memoryItemMatchesObjectType(fromMusic, 'song') || id === fromMusic.id)
      ).toBe(true)
      for (const id of ids) {
        const item = id === fromMusic.id ? fromMusic : lyricNote
        expect(memoryItemMatchesObjectType(item, 'song')).toBe(true)
      }
    }
  })
})

describe('交付门不变量③ · 交付总数硬上限', () => {
  it('强命中 + SANE 补位全开时交付 ≤ PAGE_SIZE（= SANE topK）', () => {
    expect(SANE_FUSION_TOP_K).toBe(RECALL_RESULT_PAGE_SIZE)
    const matches: RecallMatch[] = Array.from({ length: 12 }, (_, i) => {
      const item = bookmark({
        id: `aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa01${i.toString(16).padStart(2, '0')}`,
        title: `主题命中 ${i}`,
        url: `https://example.com/hit-${i}`
      })
      return {
        item,
        score: RECALL_TOP_PICK_MIN_SCORE + 20 - i,
        matchedFields: ['title'] as const
      }
    })
    const a0 = buildRecallResult('主题命中', matches, { contentTerms: ['主题', '命中'] })
    // A0 池可大于首屏；补位写回必须钉死 ≤5
    const a1Ids = matches.slice(0, 12).map(m => m.item.id)
    const fused = applySaneFusionToResult({
      a0Result: a0,
      a1SelectedIds: a1Ids,
      abstain: false,
      keywordLeaderProtected: true,
      candidatePool: matches,
      meta: { status: 'applied' }
    })
    const delivered = rankedIds(fused).length
    expect(delivered).toBeLessThanOrEqual(RECALL_RESULT_PAGE_SIZE)
    expect(fused.totalRankedCount).toBeLessThanOrEqual(RECALL_RESULT_PAGE_SIZE)
  })
})
