/**
 * 批次 recall-bare-video-evidence：
 * bare video 凭 URL 结构形态过硬门；禁 article 载体兜底；opaque 走有界未知层。
 */
import { describe, expect, it } from 'vitest'

import { createBookmarkMemoryItem } from '@/core/memory/create-memory-item'
import {
  enrichMemoryClues,
  memoryItemEmpiricalMediaObjectTypes,
  mergeEnrichmentIntoMemoryItem,
  pathnameTokensFromUrl
} from '@/core/memory/enrich-memory-clues'
import { buildRecallCardProof } from '@/core/recall/build-recall-card-proof'
import { RECALL_TYPE_UNCONFIRMED_FIELD } from '@/core/recall/build-recall-result'
import { applyRulesDialogCorrection } from '@/core/recall/dialog-correction'
import {
  enrichEmptyRecallResult,
  findRelatedGuessMatches,
  isSoftOrHedgedRecallTime
} from '@/core/recall/enrich-empty-recall-result'
import {
  memoryItemHasBareVideoUnknownLayerConflict,
  memoryItemMatchesObjectType,
  memoryItemMatchesObjectTypeForHardGate,
  recallByKeywordWithParsedClue,
  recallMatchesByConstraintNeighborhood,
  shouldHardFilterByTime
} from '@/core/recall/orchestrate-keyword-recall'
import { parseRecallClue } from '@/core/recall/parse-recall-clue'
import { mergeRecallDialogTurn } from '@/core/recall/merge-recall-dialog-turn'
import type { MemoryItem } from '@/core/memory/memory-item'
import type { RecallMatch, RecallResult } from '@/core/recall/recall-result'
import { testTranslateEn } from '@/core/i18n/test-translate-en'

const OWNER = '11111111-1111-4111-8111-111111111111'
const PROFILE = '22222222-2222-4222-8222-222222222222'
const NOW_MS = Date.parse('2026-12-31T12:00:00.000Z')

function bookmark(input: {
  id: string
  title: string
  url: string
  tags?: string[]
  keywords?: string[]
  summary?: string
  note?: string
  savedAt?: string
}): MemoryItem {
  const item = createBookmarkMemoryItem({
    ownerId: OWNER,
    sourceLocalProfileId: PROFILE,
    now: () => input.savedAt ?? '2026-12-18T12:00:00.000Z',
    payload: { title: input.title, url: input.url },
    clues: {
      tags: input.tags ?? ['bookmark'],
      ...(input.keywords ? { keywords: input.keywords } : {}),
      ...(input.summary ? { summary: input.summary } : {}),
      ...(input.note ? { note: input.note } : {})
    }
  })
  item.id = input.id
  // 钉死夹具：绕过 create 路径再 enrich，保证 bare / 快照形态可控
  item.clues.tags = [...(input.tags ?? ['bookmark'])]
  item.clues.keywords = [...(input.keywords ?? [])]
  if (!input.summary) {
    delete item.clues.summary
  }
  if (!input.note) {
    delete item.clues.note
  }
  return item
}

/** F1 快照原形态 */
function fixtureF1(): MemoryItem {
  return bookmark({
    id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbf001',
    title: '神奇四侠-电影-完整版视频在线观看-爱奇艺',
    url: 'https://www.iqiyi.com/v_19rrk1p7ok.html?audioid=3&lt=2',
    tags: ['video', 'bookmark'],
    keywords: ['video'],
    savedAt: '2026-12-18T12:00:00.000Z'
  })
}

/** F2 bare 变体（本批主夹具） */
function fixtureF2(): MemoryItem {
  return bookmark({
    id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbf002',
    title: '神奇四侠',
    url: 'https://www.iqiyi.com/v_19rrk1p7ok.html?audioid=3&lt=2',
    tags: ['bookmark'],
    keywords: [],
    savedAt: '2026-12-18T12:00:00.000Z'
  })
}

function fixtureF4(): MemoryItem {
  return bookmark({
    id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbf004',
    title: 'Pomodoro study blocks that actually stick',
    url: 'https://www.youtube.com/watch?v=yivenoStudentPomodoro01',
    tags: ['bookmark'],
    keywords: [],
    savedAt: '2026-12-20T12:00:00.000Z'
  })
}

function rankedPool(result: RecallResult): RecallMatch[] {
  return [...(result.topPick ? [result.topPick] : []), ...result.alsoPossible]
}

function mergeTurn(
  accumulated: ReturnType<typeof parseRecallClue> | null,
  utterance: string,
  priorUtterances: string[] = [],
  priorConditions?: ReturnType<typeof mergeRecallDialogTurn>['conditions']
): ReturnType<typeof mergeRecallDialogTurn> {
  const currentParsed = applyRulesDialogCorrection(
    utterance,
    parseRecallClue(utterance, { nowMs: NOW_MS }),
    accumulated
  )
  return mergeRecallDialogTurn({
    accumulated,
    currentParsed,
    priorUserUtterances: priorUtterances,
    currentUtterance: utterance,
    ...(priorConditions ? { priorConditions } : {}),
    nowMs: NOW_MS
  })
}

describe('recall-bare-video-evidence · V1/V2 结构实证单源', () => {
  it('F1 快照原形态：empirical + 硬门成立（改前改后锚）', () => {
    const f1 = fixtureF1()
    expect(memoryItemEmpiricalMediaObjectTypes(f1).has('video')).toBe(true)
    expect(memoryItemMatchesObjectType(f1, 'video')).toBe(true)
    expect(memoryItemMatchesObjectTypeForHardGate(f1, 'video')).toBe(true)
  })

  it('F2 bare：净片名 + v_<opaque>.html → empirical/硬门成立', () => {
    const f2 = fixtureF2()
    expect(f2.clues.tags).toEqual(['bookmark'])
    expect(memoryItemEmpiricalMediaObjectTypes(f2).has('video')).toBe(true)
    expect(memoryItemMatchesObjectType(f2, 'video')).toBe(true)
    expect(memoryItemMatchesObjectTypeForHardGate(f2, 'video')).toBe(true)
  })

  it('F3 换域名同形态：非 host 名单', () => {
    const cases = [
      'https://example.com/v_19rrk1p7ok.html',
      'https://example.org/watch?v=abc123',
      'https://example.net/movie/123',
      'https://example.com/media/clip.mp4'
    ]
    for (const url of cases) {
      const item = bookmark({
        id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbf03' + url.length,
        title: '神奇四侠',
        url,
        tags: ['bookmark']
      })
      expect(memoryItemEmpiricalMediaObjectTypes(item).has('video')).toBe(true)
      expect(memoryItemMatchesObjectTypeForHardGate(item, 'video')).toBe(true)
    }
  })

  it('F4 快照真 bare YouTube watch+v', () => {
    const f4 = fixtureF4()
    expect(memoryItemEmpiricalMediaObjectTypes(f4).has('video')).toBe(true)
    expect(memoryItemMatchesObjectTypeForHardGate(f4, 'video')).toBe(true)
  })

  it('F5 Netflix：词面/tag 路径不回退；净标题+/hk-en/ 无形态不凭结构成立', () => {
    const withSurface = bookmark({
      id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbf051',
      title: 'Netflix Hong Kong SAR China - Watch TV Shows Online, Watch Movies Online',
      url: 'https://www.netflix.com/hk-en/',
      tags: ['video', 'bookmark']
    })
    expect(memoryItemMatchesObjectTypeForHardGate(withSurface, 'video')).toBe(true)

    const bareHk = bookmark({
      id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbf052',
      title: 'The Night Agent',
      url: 'https://www.netflix.com/hk-en/',
      tags: ['bookmark']
    })
    expect(memoryItemEmpiricalMediaObjectTypes(bareHk).has('video')).toBe(false)
    expect(memoryItemMatchesObjectTypeForHardGate(bareHk, 'video')).toBe(false)
  })

  it('形态取舍：slug 独立 token 命中；子串不命中；opaque 负例不命中', () => {
    expect(
      memoryItemEmpiricalMediaObjectTypes(
        bookmark({
          id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbf061',
          title: 'x',
          url: 'https://example.com/blog/movie-review',
          tags: ['bookmark']
        })
      ).has('video')
    ).toBe(true)
    for (const url of [
      'https://example.com/videographer/interview',
      'https://example.com/blog/moviemaker-story',
      'https://example.com/watch/123',
      'https://example.com/v_2.html',
      'https://example.com/version_123456.html',
      'https://example.com/av_123456.html',
      'https://example.com/v_123456',
      'https://example.com/page?next=/v_123456.html'
    ]) {
      expect(
        memoryItemEmpiricalMediaObjectTypes(
          bookmark({
            id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbf06' + url.length,
            title: 'x',
            url,
            tags: ['bookmark']
          })
        ).has('video')
      ).toBe(false)
    }
  })

  it('pathname 点号切分：/video.html /movie.html /watch.html?v= /clip.mp4/ 成立；子串不破', () => {
    expect(pathnameTokensFromUrl('https://example.com/video.html')).toEqual(
      expect.arrayContaining(['video', 'html'])
    )
    expect(pathnameTokensFromUrl('https://example.com/movie.html')).toEqual(
      expect.arrayContaining(['movie', 'html'])
    )
    expect(pathnameTokensFromUrl('https://example.com/watch.html?v=abc')).toEqual(
      expect.arrayContaining(['watch', 'html'])
    )
    expect(pathnameTokensFromUrl('https://example.com/clip.mp4/')).toEqual(
      expect.arrayContaining(['clip', 'mp4'])
    )
    for (const url of [
      'https://example.com/video.html',
      'https://example.com/movie.html',
      'https://example.com/watch.html?v=abc123',
      'https://example.com/media/clip.mp4/'
    ]) {
      expect(
        memoryItemEmpiricalMediaObjectTypes(
          bookmark({
            id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbf07' + url.length,
            title: 'x',
            url,
            tags: ['bookmark']
          })
        ).has('video'),
        url
      ).toBe(true)
    }
    expect(
      memoryItemEmpiricalMediaObjectTypes(
        bookmark({
          id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbf079',
          title: 'x',
          url: 'https://example.com/videographer/interview',
          tags: ['bookmark']
        })
      ).has('video')
    ).toBe(false)
  })

  it('冲突 token：song.html / login.html 点号切分后仍精确命中', () => {
    expect(pathnameTokensFromUrl('https://example.com/song.html')).toEqual(
      expect.arrayContaining(['song', 'html'])
    )
    expect(pathnameTokensFromUrl('https://example.com/auth/login.html')).toEqual(
      expect.arrayContaining(['login', 'html'])
    )
    const songPage = bookmark({
      id: 'cccccccc-cccc-4ccc-8ccc-ccccccccs001',
      title: 'track page',
      url: 'https://example.com/song.html',
      tags: ['bookmark']
    })
    expect(memoryItemEmpiricalMediaObjectTypes(songPage).has('song')).toBe(true)
    expect(memoryItemMatchesObjectTypeForHardGate(songPage, 'video')).toBe(false)
    const loginPage = bookmark({
      id: 'cccccccc-cccc-4ccc-8ccc-ccccccccs002',
      title: 'Sign in',
      url: 'https://example.com/auth/login.html',
      tags: ['bookmark']
    })
    expect(memoryItemHasBareVideoUnknownLayerConflict(loginPage)).toBe(true)
  })
})

describe('recall-bare-video-evidence · V4 写侧 + scrub 保 tag', () => {
  it('enrichMemoryClues：URL 形态产 video tag+canonical keyword', () => {
    const result = enrichMemoryClues({
      title: '神奇四侠',
      url: 'https://example.com/v_19rrk1p7ok.html'
    })
    expect(result.tags).toContain('video')
    expect(result.keywords).toEqual(expect.arrayContaining(['video']))
  })

  it('scrub：净标题+形态 URL 保存量 video tag', () => {
    const item = bookmark({
      id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbf071',
      title: '神奇四侠',
      url: 'https://example.com/v_19rrk1p7ok.html',
      tags: ['video', 'bookmark'],
      keywords: ['video']
    })
    const kept = mergeEnrichmentIntoMemoryItem(item)
    expect(kept.item.clues.tags).toContain('video')
  })
})

describe('recall-bare-video-evidence · 精确轴负例', () => {
  it('工具页/文章/代码文档/登录/子串/watch无v/opaque负例不过 video 硬门', () => {
    const negatives = [
      bookmark({
        id: 'cccccccc-cccc-4ccc-8ccc-ccccccccn001',
        title: 'JSON Formatter',
        url: 'https://example.com/tools/json-formatter',
        tags: ['bookmark']
      }),
      bookmark({
        id: 'cccccccc-cccc-4ccc-8ccc-ccccccccn002',
        title: '流星雨观测指南',
        url: 'https://example.com/posts/meteor-guide',
        tags: ['bookmark']
      }),
      bookmark({
        id: 'cccccccc-cccc-4ccc-8ccc-ccccccccn003',
        title: '流星雨观测指南',
        url: 'https://example.com/posts/meteor-guide',
        tags: ['article', 'bookmark']
      }),
      bookmark({
        id: 'cccccccc-cccc-4ccc-8ccc-ccccccccn004',
        title: 'API Reference',
        url: 'https://example.com/docs/api/widgets',
        tags: ['bookmark']
      }),
      bookmark({
        id: 'cccccccc-cccc-4ccc-8ccc-ccccccccn005',
        title: 'Sign in',
        url: 'https://example.com/auth/login',
        tags: ['bookmark']
      })
    ]
    for (const item of negatives) {
      expect(memoryItemMatchesObjectTypeForHardGate(item, 'video')).toBe(false)
    }
  })
})

describe('recall-bare-video-evidence · V5 有界未知层', () => {
  it('证据池空时 opaque 无冲突书签进 need_a_clue：无徽标、非 top_pick、有类型未确认差异', () => {
    const bareNetflix = bookmark({
      id: 'dddddddd-dddd-4ddd-8ddd-ddddddddu001',
      title: 'The Night Agent',
      url: 'https://www.netflix.com/hk-en/',
      tags: ['bookmark'],
      savedAt: '2026-12-19T12:00:00.000Z'
    })
    const tool = bookmark({
      id: 'dddddddd-dddd-4ddd-8ddd-ddddddddu002',
      title: 'JSON Formatter',
      url: 'https://example.com/tools/json-formatter',
      tags: ['bookmark'],
      savedAt: '2026-12-20T12:00:00.000Z'
    })
    const article = bookmark({
      id: 'dddddddd-dddd-4ddd-8ddd-ddddddddu003',
      title: '流星雨观测指南',
      url: 'https://example.com/posts/meteor-guide',
      tags: ['bookmark'],
      savedAt: '2026-12-21T12:00:00.000Z'
    })
    expect(memoryItemHasBareVideoUnknownLayerConflict(tool)).toBe(true)
    expect(memoryItemHasBareVideoUnknownLayerConflict(article)).toBe(true)
    expect(memoryItemHasBareVideoUnknownLayerConflict(bareNetflix)).toBe(false)

    const t1 = mergeTurn(null, '前几天听过的歌')
    const t2 = mergeTurn(t1.merged, '记错了，不是歌，是看的电影', ['前几天听过的歌'], t1.conditions)
    const result = recallByKeywordWithParsedClue(
      [bareNetflix, tool, article],
      '记错了，不是歌，是看的电影',
      { nowMs: NOW_MS, parsed: t2.merged }
    )
    expect(result.outcome).toBe('need_a_clue')
    expect(result.topPick).toBeNull()
    const pool = rankedPool(result)
    expect(pool.map(m => m.item.id)).toContain(bareNetflix.id)
    expect(pool.map(m => m.item.id)).not.toContain(tool.id)
    expect(pool.map(m => m.item.id)).not.toContain(article.id)
    const hit = pool.find(m => m.item.id === bareNetflix.id)!
    expect(hit.matchedFields).toContain(RECALL_TYPE_UNCONFIRMED_FIELD)
    expect(hit.matchedFields).not.toContain('constraint_neighborhood')
    const proof = buildRecallCardProof(hit, testTranslateEn, { nowMs: NOW_MS })
    expect(proof.diffLines.some(line => /type not confirmed/i.test(line.text))).toBe(true)
    expect(proof.matchLines.some(line => /Fits this type/i.test(line.text))).toBe(false)
  })

  it('有证据池非空时未知层不进池', () => {
    const f2 = fixtureF2()
    const bareNetflix = bookmark({
      id: 'dddddddd-dddd-4ddd-8ddd-ddddddddu011',
      title: 'The Night Agent',
      url: 'https://www.netflix.com/hk-en/',
      tags: ['bookmark'],
      savedAt: '2026-12-19T12:00:00.000Z'
    })
    const t1 = mergeTurn(null, '前几天听过的歌')
    const t2 = mergeTurn(t1.merged, '记错了，不是歌，是看的电影', ['前几天听过的歌'], t1.conditions)
    const matches = recallMatchesByConstraintNeighborhood([f2, bareNetflix], t2.merged, NOW_MS)
    expect(matches.some(m => m.item.id === f2.id)).toBe(true)
    expect(matches.some(m => m.item.id === bareNetflix.id)).toBe(false)
    expect(matches.every(m => m.matchedFields.includes('constraint_neighborhood'))).toBe(true)
  })
})

/** C3 快照原形态：5 电影(12/18) + Netflix(12/19) + 5 歌曲(12/14)；三者皆在 recent 窗外 */
function fixtureC3Vault(): {
  movies: MemoryItem[]
  netflix: MemoryItem
  songs: MemoryItem[]
  vault: MemoryItem[]
} {
  const movies = Array.from({ length: 5 }, (_, i) =>
    bookmark({
      id: `bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbm00${i + 1}`,
      title: `神奇四侠-电影-完整版视频在线观看-爱奇艺${i ? `-${i + 1}` : ''}`,
      url: `https://www.iqiyi.com/v_19rrk1p7o${i + 1}k.html?audioid=3&lt=2`,
      tags: ['video', 'bookmark'],
      keywords: ['video'],
      savedAt: '2026-12-18T12:00:00.000Z'
    })
  )
  const netflix = bookmark({
    id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbc003',
    title: 'Netflix Hong Kong SAR China - Watch TV Shows Online, Watch Movies Online',
    url: 'https://www.netflix.com/hk-en/',
    tags: ['video', 'bookmark'],
    savedAt: '2026-12-19T12:00:00.000Z'
  })
  const songs = Array.from({ length: 5 }, (_, i) =>
    bookmark({
      id: `aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaa00${i + 1}`,
      title: `晴天${i + 1} - 周杰伦`,
      url: `https://y.qq.com/n/ryqq/songDetail/qingtian${i + 1}`,
      tags: ['song', 'bookmark'],
      summary: '听歌曲目：晴天',
      savedAt: '2026-12-14T09:00:00.000Z'
    })
  )
  return { movies, netflix, songs, vault: [...movies, netflix, ...songs] }
}

describe('recall-bare-video-evidence · C3 集成 + F1 逐门账本', () => {
  it('F1 逐门账本：池构建/硬门/交付均过（改前即应出卡层）', () => {
    const f1 = fixtureF1()
    const ledger = {
      empirical: memoryItemEmpiricalMediaObjectTypes(f1).has('video'),
      soft: memoryItemMatchesObjectType(f1, 'video'),
      hardGate: memoryItemMatchesObjectTypeForHardGate(f1, 'video')
    }
    expect(ledger).toEqual({ empirical: true, soft: true, hardGate: true })
  })

  it('C3：turn1 歌 → turn2 电影；F1/F2 进 ranked，歌曲零出现', () => {
    const f1 = fixtureF1()
    const f2 = fixtureF2()
    const netflix = bookmark({
      id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbc003',
      title: 'Netflix Hong Kong SAR China - Watch TV Shows Online, Watch Movies Online',
      url: 'https://www.netflix.com/hk-en/',
      tags: ['video', 'bookmark'],
      savedAt: '2026-12-19T12:00:00.000Z'
    })
    const song = bookmark({
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaac001',
      title: '晴天 - 周杰伦',
      url: 'https://y.qq.com/n/ryqq/songDetail/qingtian',
      tags: ['song', 'bookmark'],
      summary: '听歌曲目：晴天',
      savedAt: '2026-12-14T09:00:00.000Z'
    })
    const t1 = mergeTurn(null, '前几天听过的歌')
    const t2 = mergeTurn(t1.merged, '记错了，不是歌，是看的电影', ['前几天听过的歌'], t1.conditions)
    const result = recallByKeywordWithParsedClue(
      [f1, f2, netflix, song],
      '记错了，不是歌，是看的电影',
      { nowMs: NOW_MS, parsed: t2.merged }
    )
    expect(result.outcome).not.toBe('no_match')
    expect(result.relatedGuess == null || rankedPool(result).length > 0).toBe(true)
    const pool = rankedPool(result)
    expect(pool.length).toBeGreaterThan(0)
    expect(pool.every(m => !memoryItemMatchesObjectType(m.item, 'song'))).toBe(true)
    expect(pool.some(m => m.item.id === f1.id || m.item.id === f2.id)).toBe(true)
  })

  it('C3 全链：5 电影+Netflix+5 歌；dialog merge；电影在 ranked、歌曲零、非 no_match 单 Netflix guess', () => {
    const { movies, netflix, songs, vault } = fixtureC3Vault()
    const t1 = mergeTurn(null, '前几天听过的歌')
    const t2 = mergeTurn(t1.merged, '记错了，不是歌，是看的电影', ['前几天听过的歌'], t1.conditions)

    // 逐门账本（生产形态）
    const neighborhood = recallMatchesByConstraintNeighborhood(vault, t2.merged, NOW_MS)
    const firmVideoIds = neighborhood
      .filter(m => memoryItemMatchesObjectTypeForHardGate(m.item, 'video'))
      .map(m => m.item.id)
    expect(firmVideoIds).toEqual(expect.arrayContaining(movies.map(m => m.id)))
    expect(firmVideoIds).toContain(netflix.id)
    expect(shouldHardFilterByTime(t2.merged)).toBe(false)
    expect(isSoftOrHedgedRecallTime(t2.merged)).toBe(true)

    const raw = recallByKeywordWithParsedClue(vault, '记错了，不是歌，是看的电影', {
      nowMs: NOW_MS,
      parsed: t2.merged
    })
    const result = enrichEmptyRecallResult(raw, vault, t2.merged)
    expect(result.outcome).not.toBe('no_match')
    const pool = rankedPool(result)
    expect(pool.some(m => movies.some(movie => movie.id === m.item.id))).toBe(true)
    expect(pool.every(m => !songs.some(song => song.id === m.item.id))).toBe(true)
    expect(pool.every(m => !memoryItemMatchesObjectType(m.item, 'song'))).toBe(true)
  })

  it('C3 soft 假空回收：强制 no_match 后 enrich 回落电影近邻（不得只挂 Netflix guess）', () => {
    const { movies, netflix, songs, vault } = fixtureC3Vault()
    const t1 = mergeTurn(null, '前几天听过的歌')
    const t2 = mergeTurn(t1.merged, '记错了，不是歌，是看的电影', ['前几天听过的歌'], t1.conditions)
    expect(isSoftOrHedgedRecallTime(t2.merged)).toBe(true)

    const forcedEmpty: RecallResult = {
      outcome: 'no_match',
      topPick: null,
      alsoPossible: [],
      totalRankedCount: 0,
      clue: '记错了，不是歌，是看的电影',
      parsed: t2.merged,
      emptyKind: 'constrained_none',
      relatedGuess: null
    }
    const recovered = enrichEmptyRecallResult(forcedEmpty, vault, t2.merged)
    expect(recovered.outcome).not.toBe('no_match')
    const pool = rankedPool(recovered)
    expect(pool.some(m => movies.some(movie => movie.id === m.item.id))).toBe(true)
    expect(pool.map(m => m.item.id)).toContain(netflix.id)
    expect(pool.every(m => !songs.some(song => song.id === m.item.id))).toBe(true)
    // guess 有界 API：≤pageSize；须含 Netflix + 至少一张电影（不得只留 1）
    const guesses = findRelatedGuessMatches(vault, t2.merged)
    expect(guesses.length).toBeGreaterThan(1)
    expect(guesses.length).toBeLessThanOrEqual(5)
    expect(guesses.some(g => g.item.id === netflix.id)).toBe(true)
    expect(guesses.some(g => movies.some(m => m.id === g.item.id))).toBe(true)
  })

  it('负例 firm「昨天看的电影」窗外：硬筛语义保留；歌曲零；不得 top_pick 假装窗内', () => {
    const { songs, vault } = fixtureC3Vault()
    const parsed = parseRecallClue('昨天看的电影', { nowMs: NOW_MS })
    expect(parsed.timeConfidence).toBe('high')
    expect(shouldHardFilterByTime(parsed)).toBe(true)
    expect(isSoftOrHedgedRecallTime(parsed)).toBe(false)
    const matches = recallMatchesByConstraintNeighborhood(vault, parsed, NOW_MS)
    expect(matches.every(m => !songs.some(s => s.id === m.item.id))).toBe(true)
    const result = recallByKeywordWithParsedClue(vault, '昨天看的电影', {
      nowMs: NOW_MS,
      parsed
    })
    const pool = rankedPool(result)
    expect(pool.every(m => !memoryItemMatchesObjectType(m.item, 'song'))).toBe(true)
    // soft reopen 可出近邻；窗外不得冒充 top_pick
    expect(result.outcome).not.toBe('top_pick')
  })
})
