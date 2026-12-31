/**
 * 意外输入批 2A：类型锚不蒸发 + 类型硬门 + 弱匹配诚实呈现探针。
 */
import { describe, expect, it } from 'vitest'

import {
  createBookmarkMemoryItem,
  createTextExcerptMemoryItem
} from '@/core/memory/create-memory-item'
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
import type { ParsedRecallClue } from '@/core/recall/parse-recall-clue-types'
import { withTypeAnchor } from '@/core/recall/type-anchor'

const NOW_MS = Date.parse('2026-12-14T00:00:00.000Z')
const OWNER = '11111111-1111-4111-8111-111111111111'
const PROFILE = '22222222-2222-4222-8222-222222222222'

function excerpt(input: {
  id: string
  title: string
  text: string
  tags?: string[]
  summary?: string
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
  const tags = [...item.clues.tags, ...(input.tags ?? [])]
  const summary =
    input.summary ??
    (tags.some(tag => tag.trim().toLowerCase() === 'song') ? '听歌曲目' : undefined)
  return {
    ...item,
    id: input.id,
    createdAt,
    updatedAt: createdAt,
    clues: {
      ...item.clues,
      title: input.title,
      textExcerpt: input.text,
      tags,
      ...(summary ? { summary } : {})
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

describe('typeAnchor · video 硬门不挡书签形态视频内容', () => {
  function bookmark(input: {
    id: string
    title: string
    url: string
    domain: string
    tags?: string[]
    summary?: string
  }): MemoryItem {
    const tags = input.tags ?? []
    const summary =
      input.summary ??
      (tags.some(tag => tag.trim().toLowerCase() === 'song') ? '听歌曲目' : undefined)
    const item = createBookmarkMemoryItem({
      ownerId: OWNER,
      sourceLocalProfileId: PROFILE,
      now: () => '2026-12-01T10:00:00.000Z',
      payload: {
        title: input.title,
        url: input.url,
        domain: input.domain
      },
      clues: {
        ...(tags.length > 0 ? { tags } : {}),
        ...(summary ? { summary } : {})
      }
    })
    return { ...item, id: input.id }
  }

  /** 模拟 LLM 拆好的内容词（规则路径常把整段中文粘成一词，本批测类型门而非分词）。 */
  function withVideoContent(
    clue: string,
    contentTerms: string[],
    base: ParsedRecallClue = parseRecallClue(clue, { nowMs: NOW_MS })
  ): ParsedRecallClue {
    return {
      ...base,
      contentTerms,
      objectTypes: ['video'],
      typeAnchor: 'video'
    }
  }

  it('电影内容证据（标题词面/tag）过 video 硬门；歌曲书签不污染；host 不作硬门', () => {
    // 内容理解：标题含「电影」；故意用非名单 host，证明不靠平台表
    const movie = bookmark({
      id: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
      title: '漫威 复仇者联盟 电影',
      url: 'https://stream.example.org/v_19rr7p0g.html',
      domain: 'stream.example.org'
    })
    const songBm = bookmark({
      id: 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',
      title: '漫威主题曲',
      url: 'https://music.163.com/song?id=1',
      domain: 'music.163.com',
      tags: ['song']
    })
    // host 在「旧名单」但无 video URL 形态 / 词面 → 不得硬门认 video
    const musicHostEssay = bookmark({
      id: 'abababab-abab-4aba-8aba-abababababab',
      title: '音乐产业报告',
      url: 'https://www.youtube.com/channel/UCreport',
      domain: 'www.youtube.com'
    })
    expect(memoryItemMatchesObjectType(movie, 'video')).toBe(true)
    expect(memoryItemMatchesObjectType(songBm, 'video')).toBe(false)
    expect(memoryItemMatchesObjectType(musicHostEssay, 'video')).toBe(false)

    const clue = '想看漫威电影'
    const result = recallByKeywordWithParsedClue([movie, songBm, musicHostEssay], clue, {
      nowMs: NOW_MS,
      parsed: withVideoContent(clue, ['漫威'])
    })
    const pool = [...(result.topPick ? [result.topPick] : []), ...result.alsoPossible]
    expect(result.outcome).not.toBe('no_match')
    expect(pool.some(match => match.item.id === movie.id)).toBe(true)
    expect(pool.every(match => memoryItemMatchesObjectType(match.item, 'video'))).toBe(true)
    expect(pool.some(match => match.item.id === songBm.id)).toBe(false)
  })

  it('内容证据 tag 认 video；标题对齐时可召回（不靠 host）', () => {
    const ytCom = bookmark({
      id: 'ffffffff-ffff-4fff-8fff-ffffffffffff',
      title: '哲学论证是不是抬杠',
      url: 'https://www.youtube.com/watch?v=phil01',
      domain: 'www.youtube.com',
      tags: ['video']
    })
    const ytBe = bookmark({
      id: '99999999-9999-4999-8999-999999999999',
      title: '哲学论证是不是抬杠',
      url: 'https://cdn.example.org/phil01',
      domain: 'cdn.example.org',
      tags: ['video']
    })
    expect(memoryItemMatchesObjectType(ytCom, 'video')).toBe(true)
    expect(memoryItemMatchesObjectType(ytBe, 'video')).toBe(true)

    const clue = '讲哲学论证是不是抬杠的视频'
    for (const item of [ytCom, ytBe]) {
      const result = recallByKeywordWithParsedClue([item], clue, {
        nowMs: NOW_MS,
        parsed: withVideoContent(clue, ['哲学', '论证', '抬杠'])
      })
      const url = item.type === 'bookmark' ? item.payload.url : ''
      expect(result.outcome, url).not.toBe('no_match')
      expect(result.topPick?.item.id ?? result.alsoPossible[0]?.item.id).toBe(item.id)
    }
  })

  it('库无视频内容 → video 线索诚实 constrained_none（假命中为零）', () => {
    const articleOnly = bookmark({
      id: 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee',
      title: '漫威宇宙设定资料',
      url: 'https://example.com/marvel-wiki',
      domain: 'example.com'
    })
    const songOnly = excerpt({
      id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
      title: '缓解心情的歌单',
      text: '一首缓解心情的歌 · calm mood song',
      tags: ['song']
    })
    expect(memoryItemMatchesObjectType(articleOnly, 'video')).toBe(false)

    const clue = '想看漫威电影'
    const result = recallByKeywordWithParsedClue([articleOnly, songOnly], clue, {
      nowMs: NOW_MS,
      parsed: withVideoContent(clue, ['漫威'])
    })
    expect(result.outcome).toBe('no_match')
    expect(result.emptyKind).toBe('constrained_none')
    expect(result.parsed?.typeAnchor).toBe('video')
  })

  it('歌曲型线索不被视频内容书签污染', () => {
    const movie = bookmark({
      id: 'bbbbbbbb-cccc-4ddd-8eee-ffffffffffff',
      title: '漫威 配乐欣赏 电影',
      url: 'https://stream.example.org/v_score.html',
      domain: 'stream.example.org',
      tags: ['video']
    })
    const songBm = bookmark({
      id: 'cccccccc-dddd-4eee-8fff-aaaaaaaaaaaa',
      title: '漫威主题曲',
      url: 'https://music.163.com/song?id=99',
      domain: 'music.163.com',
      tags: ['song']
    })
    const clue = '找首漫威的歌'
    const parsed = parseRecallClue(clue, { nowMs: NOW_MS })
    expect(parsed.typeAnchor).toBe('song')
    const result = recallByKeywordWithParsedClue([movie, songBm], clue, {
      nowMs: NOW_MS,
      parsed: { ...parsed, contentTerms: ['漫威'] }
    })
    const pool = [...(result.topPick ? [result.topPick] : []), ...result.alsoPossible]
    expect(pool.length).toBeGreaterThan(0)
    expect(pool.every(match => memoryItemMatchesObjectType(match.item, 'song'))).toBe(true)
    expect(pool.some(match => match.item.id === movie.id)).toBe(false)
  })

  /**
   * 真机续修：LLM 常把英文放 content、中文主题放 bridge；单桥接过不了佐证门，
   * 类型证据根本没机会判 → 整类 0 卡「没有相关的视频」。
   * 线索原文已出现的桥接词须当 content 佐证（非灰名单同义）。
   */
  it('无实体词视频泛找：英文 content + 线索表面中文 bridge → 内容证据书签进邻域', () => {
    const movie = bookmark({
      id: 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeffff',
      title: '漫威 复仇者联盟 电影',
      url: 'https://stream.example.org/v_marvel.html',
      domain: 'stream.example.org'
    })
    const mathYt = bookmark({
      id: 'bbbbbbbb-cccc-4ddd-8eee-ffffaaaaaaaa',
      title: '线性代数本质 · 数学可视化',
      url: 'https://www.youtube.com/watch?v=math01',
      domain: 'www.youtube.com',
      tags: ['video']
    })
    const songBm = bookmark({
      id: 'cccccccc-dddd-4eee-8fff-aaaabbbbcccc',
      title: '漫威主题曲',
      url: 'https://music.163.com/song?id=42',
      domain: 'music.163.com',
      tags: ['song']
    })

    const marvelClue = '想看漫威电影'
    const marvel = recallByKeywordWithParsedClue([movie, mathYt, songBm], marvelClue, {
      nowMs: NOW_MS,
      parsed: withVideoContent(marvelClue, ['marvel'], {
        ...parseRecallClue(marvelClue, { nowMs: NOW_MS }),
        contentTerms: ['marvel'],
        bridgeTerms: ['漫威'],
        objectTypes: ['video'],
        typeAnchor: 'video'
      })
    })
    const marvelPool = [...(marvel.topPick ? [marvel.topPick] : []), ...marvel.alsoPossible]
    expect(marvel.outcome).not.toBe('no_match')
    expect(marvelPool.some(match => match.item.id === movie.id)).toBe(true)
    expect(marvelPool.every(match => memoryItemMatchesObjectType(match.item, 'video'))).toBe(true)
    expect(marvelPool.some(match => match.item.id === songBm.id)).toBe(false)

    const mathClue = '找个讲数学的视频看看'
    const math = recallByKeywordWithParsedClue([movie, mathYt, songBm], mathClue, {
      nowMs: NOW_MS,
      parsed: withVideoContent(mathClue, ['math'], {
        ...parseRecallClue(mathClue, { nowMs: NOW_MS }),
        contentTerms: ['math'],
        bridgeTerms: ['数学'],
        objectTypes: ['video'],
        typeAnchor: 'video'
      })
    })
    const mathPool = [...(math.topPick ? [math.topPick] : []), ...math.alsoPossible]
    expect(math.outcome).not.toBe('no_match')
    expect(mathPool.some(match => match.item.id === mathYt.id)).toBe(true)
    expect(mathPool.some(match => match.item.id === movie.id)).toBe(false)
  })

  it('假 cognate 单桥接 + 类型不命中 → 仍诚实空（不升 content；第四条不放行）', () => {
    // 非视频 host：类型约束 video 不命中；单 bridge「blackout」不得冒充主题佐证
    const hrDoc = bookmark({
      id: 'dddddddd-eeee-4fff-8aaa-bbbbbbbbcccc',
      title: 'PTO blackout dates',
      url: 'https://hr.example.com/pto/blackout-windows',
      domain: 'hr.example.com'
    })
    const clue = '讲黑洞信息悖论的视频'
    const result = recallByKeywordWithParsedClue([hrDoc], clue, {
      nowMs: NOW_MS,
      parsed: withVideoContent(clue, ['黑洞'], {
        ...parseRecallClue(clue, { nowMs: NOW_MS }),
        contentTerms: ['黑洞'],
        bridgeTerms: ['blackout'],
        objectTypes: ['video'],
        typeAnchor: 'video'
      })
    })
    expect(result.outcome).toBe('no_match')
  })

  it('纪录片硬门：标题含 documentary 的 X 帖（无 video 证据）拦截；tags video 正例出卡', () => {
    const xTweet = bookmark({
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa2101',
      title: 'Wildlife documentary thread',
      url: 'https://x.com/user/status/42',
      domain: 'x.com',
      tags: ['bookmark']
    })
    const bbcDoc = bookmark({
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa2102',
      title: 'BBC Wildlife Documentary',
      url: 'https://www.bbc.com/programmes/wildlife-doc',
      domain: 'www.bbc.com',
      tags: ['video']
    })
    expect(memoryItemMatchesObjectType(xTweet, 'video')).toBe(false)
    expect(memoryItemMatchesObjectType(bbcDoc, 'video')).toBe(true)
    // clueOnly：标题 documentary  alone 不规则 enrichment 钉 video
    expect(memoryItemMatchesObjectType(xTweet, 'video')).toBe(false)

    const clue = '想看纪录片'
    const parsed = parseRecallClue(clue, { nowMs: NOW_MS })
    expect(parsed.typeAnchor).toBe('video')
    expect(parsed.objectTypes).toEqual(['video'])
    expect(shouldApplyTypeHardGate('video', clue)).toBe(true)

    const poolIds = (result: {
      topPick: { item: MemoryItem } | null
      alsoPossible: Array<{ item: MemoryItem }>
    }) => [
      ...(result.topPick ? [result.topPick.item.id] : []),
      ...result.alsoPossible.map(match => match.item.id)
    ]

    // 无 video 证据：硬门不认；type-only 证据池空 → 有界未知层 need_a_clue（无徽标、非 top_pick）
    const blocked = recallByKeywordWithParsedClue([xTweet], clue, {
      nowMs: NOW_MS,
      parsed
    })
    expect(blocked.outcome).toBe('need_a_clue')
    expect(blocked.topPick).toBeNull()
    expect(poolIds(blocked)).toContain(xTweet.id)
    const unknown = blocked.alsoPossible.find(match => match.item.id === xTweet.id)
    expect(unknown?.matchedFields).toContain('type_unconfirmed')
    expect(unknown?.matchedFields).not.toContain('constraint_neighborhood')

    // 有证据池非空时未知层不进；X 帖仍不过硬门
    const hit = recallByKeywordWithParsedClue([bbcDoc, xTweet], clue, {
      nowMs: NOW_MS,
      parsed
    })
    const hitIds = poolIds(hit)
    expect(hitIds).toContain(bbcDoc.id)
    expect(hitIds).not.toContain(xTweet.id)
  })
})
