/**
 * 视频泛找 · 佐证语义接线：单 bridge 强语义 / 纯语义上位主题 / 错位库。
 * 失败先行：须走 fuseHybridMatches 全链（禁止只测 recallByKeywordWithParsedClue）。
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

import {
  createBookmarkMemoryItem,
  createTextExcerptMemoryItem
} from '@/core/memory/create-memory-item'
import type { MemoryItem } from '@/core/memory/memory-item'
import { HYBRID_SEMANTIC_NEIGHBOR_LIMIT } from '@/core/recall/hybrid-fusion'
import type { ParsedRecallClue } from '@/core/recall/parse-recall-clue-types'
import { mapLlmProposalToParsedClue } from '@/core/recall/understand/map-llm-proposal-to-parsed'
import { HYBRID_FAKE_EMBEDDING_DIM } from '../../../../tests/eval/hybrid-fake-embedding'
import {
  makeSeedUnitVector,
  makeVectorAtCosine
} from '../../../../tests/eval/semantic-note-eval-cases'

const {
  getWorkerApiAccessTokenMock,
  getClueLlmCompleterMock,
  applyStoredOutcomePairsToMatchesMock
} = vi.hoisted(() => ({
  getWorkerApiAccessTokenMock: vi.fn(async () => 'test-token-video-semantic'),
  getClueLlmCompleterMock: vi.fn(() => async () => ({ reply: 'ok', chips: [] })),
  applyStoredOutcomePairsToMatchesMock: vi.fn(async (matches: unknown[]) => matches)
}))

vi.mock('@/infrastructure/identity/worker-api-access-token', () => ({
  getWorkerApiAccessToken: getWorkerApiAccessTokenMock
}))

vi.mock('@/application/recall/clue-llm-completer-registry', () => ({
  getClueLlmCompleter: getClueLlmCompleterMock,
  getClueLlmCompleterDetailed: vi.fn(() => undefined)
}))

vi.mock('@/application/recall/apply-recall-context', () => ({
  applyPageContextToMatches: vi.fn((matches: unknown[]) => matches),
  applyStoredOutcomePairsToMatches: applyStoredOutcomePairsToMatchesMock
}))

vi.mock('@/infrastructure/browser/browser-online', async importOriginal => {
  const actual = await importOriginal<typeof import('@/infrastructure/browser/browser-online')>()
  return {
    ...actual,
    readBrowserOnline: vi.fn(() => true)
  }
})

import { fuseHybridMatches } from '@/application/recall/backends/hybrid-recall-backend'
import { createRecallFlowTrace } from '@/application/recall/create-recall-flow-trace'
import { HYBRID_PURE_SEMANTIC_DELIVERY_MIN_COSINE } from '@/core/recall/hybrid-fusion'
import { buildLlmParseClueMessages } from '@/core/recall/understand/build-llm-parse-prompt'
import { parseRecallClue } from '@/core/recall/parse-recall-clue'

const OWNER = '11111111-1111-4111-8111-111111111111'
const PROFILE = '22222222-2222-4222-8222-222222222222'
const NOW_MS = Date.parse('2026-12-01T10:00:00.000Z')
const DIM = HYBRID_FAKE_EMBEDDING_DIM

function withEmbedding(item: MemoryItem, embedding: number[]): MemoryItem {
  return {
    ...item,
    clues: {
      ...item.clues,
      embedding,
      embeddingModel: '@cf/baai/bge-m3',
      embeddingDim: DIM
    }
  }
}

function bookmark(input: {
  id: string
  title: string
  url: string
  domain: string
  /**
   * 类型证据。废 host→类型表后视频 fixture 须显式 `['video']`；
   * 非视频用 `[]` / 其它 tag，勿省略误吃默认。
   */
  tags?: string[]
  embedding: number[]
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
    ...(input.tags !== undefined ? { clues: { tags: input.tags } } : {})
  })
  return withEmbedding({ ...item, id: input.id }, input.embedding)
}

/** 视频书签：默认 tags=['video']（类型硬门证据）。 */
function videoBookmark(
  input: Omit<Parameters<typeof bookmark>[0], 'tags'> & { tags?: string[] }
): MemoryItem {
  return bookmark({ ...input, tags: input.tags ?? ['video'] })
}

function excerpt(input: {
  id: string
  title: string
  text: string
  url: string
  embedding: number[]
}): MemoryItem {
  const item = createTextExcerptMemoryItem({
    ownerId: OWNER,
    sourceLocalProfileId: PROFILE,
    now: () => '2026-12-01T10:00:00.000Z',
    payload: {
      selectedText: input.text,
      sourceUrl: input.url,
      pageTitle: input.title
    }
  })
  return withEmbedding({ ...item, id: input.id }, input.embedding)
}

function poolIds(result: {
  topPick: { item: MemoryItem } | null
  alsoPossible: { item: MemoryItem }[]
}): string[] {
  return [
    ...(result.topPick ? [result.topPick.item.id] : []),
    ...result.alsoPossible.map(match => match.item.id)
  ]
}

function videoThemeParsed(
  clue: string,
  proposal: {
    contentTerms: string[]
    bridgeTerms: string[]
  }
): ParsedRecallClue {
  return mapLlmProposalToParsedClue(
    clue,
    {
      intent: 'recall',
      objectTypes: ['video'],
      contentTerms: proposal.contentTerms,
      bridgeTerms: proposal.bridgeTerms,
      confidence: 'high'
    },
    NOW_MS
  )
}

describe('fuseHybridMatches · 视频泛找佐证语义接线', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    getWorkerApiAccessTokenMock.mockResolvedValue('test-token-video-semantic')
    getClueLlmCompleterMock.mockReturnValue(async () => ({ reply: 'ok', chips: [] }))
    applyStoredOutcomePairsToMatchesMock.mockImplementation(async matches => matches)
  })

  it('单 bridge 强语义：Marvel/Math 英文标题余弦约 0.72 出卡；黑洞+blackout 类型不命中约 0.15 仍空', async () => {
    const marvelQuery = makeSeedUnitVector('clue-marvel-theme', DIM)
    const mathQuery = makeSeedUnitVector('clue-math-theme', DIM)
    const marvelVideo = videoBookmark({
      id: 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeee0001',
      title: 'Marvel Studios Avengers Trailer',
      url: 'https://www.youtube.com/watch?v=marvel-trailer',
      domain: 'www.youtube.com',
      embedding: makeVectorAtCosine(marvelQuery, 0.72, 'marvel-video')
    })
    const mathVideo = videoBookmark({
      id: 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeee0002',
      title: 'The Map of Mathematics',
      url: 'https://www.youtube.com/watch?v=map-of-math',
      domain: 'www.youtube.com',
      embedding: makeVectorAtCosine(mathQuery, 0.72, 'math-video')
    })
    // 非视频 host：类型不命中 → 第四条不放行；弱余弦亦不得靠单 bridge 出卡
    const blackoutHr = bookmark({
      id: 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeee0003',
      title: 'PTO blackout dates',
      url: 'https://hr.example.com/pto/blackout-windows',
      domain: 'hr.example.com',
      embedding: makeVectorAtCosine(makeSeedUnitVector('clue-blackhole', DIM), 0.15, 'blackout')
    })

    const marvelClue = '想看漫威的视频'
    const marvelParsed = videoThemeParsed(marvelClue, {
      contentTerms: ['漫威'],
      bridgeTerms: ['marvel']
    })
    expect(marvelParsed.typeAnchor).toBe('video')
    expect(marvelParsed.bridgeTerms).toEqual(expect.arrayContaining(['marvel']))

    const marvelFused = await fuseHybridMatches({
      displayClue: marvelClue,
      pairClue: marvelClue,
      items: [marvelVideo, mathVideo],
      filterClue: '漫威 marvel video',
      parsed: marvelParsed,
      clueEmbeddingText: '漫威 marvel',
      queryVector: marvelQuery,
      trace: createRecallFlowTrace('RecallFlow')
    })
    expect(marvelFused).not.toBeNull()
    expect(marvelFused!.result.outcome).not.toBe('no_match')
    expect(poolIds(marvelFused!.result)).toContain(marvelVideo.id)

    const mathClue = '找个讲数学的视频看看'
    const mathParsed = videoThemeParsed(mathClue, {
      contentTerms: ['数学'],
      bridgeTerms: ['math']
    })
    const mathFused = await fuseHybridMatches({
      displayClue: mathClue,
      pairClue: mathClue,
      items: [marvelVideo, mathVideo],
      filterClue: '数学 math video',
      parsed: mathParsed,
      clueEmbeddingText: '数学 math',
      queryVector: mathQuery,
      trace: createRecallFlowTrace('RecallFlow')
    })
    expect(mathFused).not.toBeNull()
    expect(mathFused!.result.outcome).not.toBe('no_match')
    expect(poolIds(mathFused!.result)).toContain(mathVideo.id)

    const holeClue = '讲黑洞信息悖论的视频'
    const holeParsed = videoThemeParsed(holeClue, {
      contentTerms: ['黑洞'],
      bridgeTerms: ['blackout']
    })
    const holeFused = await fuseHybridMatches({
      displayClue: holeClue,
      pairClue: holeClue,
      items: [blackoutHr],
      filterClue: '黑洞 blackout video',
      parsed: holeParsed,
      clueEmbeddingText: '黑洞 blackout',
      queryVector: makeSeedUnitVector('clue-blackhole', DIM),
      trace: createRecallFlowTrace('RecallFlow')
    })
    // 类型不命中 + 弱余弦：不得靠单 bridge 出卡；fuse 可 null（降级）或诚实 no_match
    if (holeFused == null) {
      expect(holeFused).toBeNull()
    } else {
      expect(holeFused.result.outcome).toBe('no_match')
      expect(poolIds(holeFused.result)).toHaveLength(0)
    }
  })

  it('纯语义上位主题：25 篇非视频占满 Top-24 时视频仍进池；NEG 约 0.35 仍空', async () => {
    const query = makeSeedUnitVector('clue-avengers-theme', DIM)
    // 标题含「漫威」占满关键词池，迫使 semantic 走默认 Top-24（非 expanded）
    const articles = Array.from({ length: 25 }, (_, index) =>
      bookmark({
        id: `bbbbbbbb-cccc-4ddd-8eee-${String(index + 1).padStart(12, '0')}`,
        title: `漫威 cinema culture article ${index + 1}`,
        url: `https://example.com/article/${index + 1}`,
        domain: 'example.com',
        embedding: makeVectorAtCosine(query, 0.71 - index * 0.001, `article-${index}`)
      })
    )
    const iqiyiVideo = videoBookmark({
      id: 'cccccccc-dddd-4eee-8fff-aaaaaaaa0001',
      title: '复仇者联盟4',
      url: 'https://www.iqiyi.com/v_avengers4.html',
      domain: 'www.iqiyi.com',
      embedding: makeVectorAtCosine(query, 0.7, 'iqiyi-avengers4')
    })
    // 全局第 25：前 24 篇文章余弦更高；视频仅在类型内第 1
    expect(HYBRID_SEMANTIC_NEIGHBOR_LIMIT).toBe(24)

    const clue = '想看漫威电影'
    const parsed = videoThemeParsed(clue, {
      contentTerms: ['漫威'],
      bridgeTerms: []
    })
    expect(parsed.typeAnchor).toBe('video')

    const fused = await fuseHybridMatches({
      displayClue: clue,
      pairClue: clue,
      items: [...articles, iqiyiVideo],
      filterClue: '漫威 movie video',
      parsed,
      clueEmbeddingText: '漫威 movie',
      queryVector: query,
      trace: createRecallFlowTrace('RecallFlow')
    })
    expect(fused).not.toBeNull()
    // 零字面不得直出 top_pick
    expect(fused!.result.outcome).toBe('need_a_clue')
    expect(fused!.result.topPick).toBeNull()
    expect(poolIds(fused!.result)).toContain(iqiyiVideo.id)

    const negQuery = makeSeedUnitVector('clue-neg-weak', DIM)
    const negVideo = videoBookmark({
      id: 'dddddddd-eeee-4fff-8aaa-bbbbbbbb0001',
      title: 'Random cooking vlog',
      url: 'https://www.youtube.com/watch?v=cooking-neg',
      domain: 'www.youtube.com',
      embedding: makeVectorAtCosine(negQuery, 0.35, 'neg-cooking')
    })
    for (const [label, negClue, contentTerms] of [
      ['NEG-04', '讲黑洞信息悖论的视频', ['黑洞']],
      ['NEG-08', '找个讲量子纠缠的视频', ['量子纠缠']],
      ['NEG-13', '想看宇宙膨胀的视频', ['宇宙膨胀']]
    ] as const) {
      const negParsed = videoThemeParsed(negClue, {
        contentTerms: [...contentTerms],
        bridgeTerms: []
      })
      const negFused = await fuseHybridMatches({
        displayClue: negClue,
        pairClue: negClue,
        items: [negVideo],
        filterClue: `${contentTerms.join(' ')} video`,
        parsed: negParsed,
        clueEmbeddingText: contentTerms.join(' '),
        queryVector: negQuery,
        trace: createRecallFlowTrace('RecallFlow')
      })
      if (negFused == null) {
        expect(negFused, label).toBeNull()
      } else {
        expect(negFused.result.outcome, label).toBe('no_match')
        expect(poolIds(negFused.result), label).toHaveLength(0)
      }
    }
  })

  it('错位库：线性代数视频 / 复仇者联盟4 在 LLM A-02/A-03 形态下进邻域', async () => {
    const mathQuery = makeSeedUnitVector('clue-linear-algebra', DIM)
    const marvelQuery = makeSeedUnitVector('clue-marvel-misalign', DIM)
    const linearVideo = videoBookmark({
      id: 'eeeeeeee-ffff-4aaa-8bbb-cccccccc0001',
      title: 'Essence of linear algebra',
      url: 'https://www.youtube.com/watch?v=essence-la',
      domain: 'www.youtube.com',
      embedding: makeVectorAtCosine(mathQuery, 0.72, 'essence-la')
    })
    const inductionNote = excerpt({
      id: 'eeeeeeee-ffff-4aaa-8bbb-cccccccc0002',
      title: '数学归纳法笔记',
      text: '用数学归纳法证明数列通项公式的步骤整理。',
      url: 'https://notes.example.com/induction',
      embedding: makeVectorAtCosine(mathQuery, 0.55, 'induction-note')
    })
    const avengersVideo = videoBookmark({
      id: 'ffffffff-aaaa-4bbb-8ccc-dddddddd0001',
      title: '复仇者联盟4',
      url: 'https://www.iqiyi.com/v_avengers4_misalign.html',
      domain: 'www.iqiyi.com',
      embedding: makeVectorAtCosine(marvelQuery, 0.71, 'avengers4-misalign')
    })
    const themeSong = bookmark({
      id: 'ffffffff-aaaa-4bbb-8ccc-dddddddd0002',
      title: '漫威主题曲',
      url: 'https://music.163.com/song?id=marvel-theme',
      domain: 'music.163.com',
      tags: ['song'],
      embedding: makeVectorAtCosine(marvelQuery, 0.6, 'marvel-theme-song')
    })
    const loreDoc = bookmark({
      id: 'ffffffff-aaaa-4bbb-8ccc-dddddddd0003',
      title: '漫威宇宙设定资料',
      url: 'https://wiki.example.com/mcu-lore',
      domain: 'wiki.example.com',
      embedding: makeVectorAtCosine(marvelQuery, 0.62, 'mcu-lore')
    })

    const a02Clue = '找个讲数学的视频看看'
    const a02Parsed = videoThemeParsed(a02Clue, {
      contentTerms: ['找个讲数学的视频看看'],
      bridgeTerms: []
    })
    expect(a02Parsed.contentTerms).toContain('数学')
    expect(a02Parsed.contentTerms.some(term => /视频/.test(term))).toBe(false)

    const a02Fused = await fuseHybridMatches({
      displayClue: a02Clue,
      pairClue: a02Clue,
      items: [linearVideo, inductionNote],
      filterClue: a02Parsed.contentTerms.join(' '),
      parsed: a02Parsed,
      clueEmbeddingText: a02Parsed.contentTerms.join(' '),
      queryVector: mathQuery,
      trace: createRecallFlowTrace('RecallFlow')
    })
    expect(a02Fused).not.toBeNull()
    expect(a02Fused!.result.outcome).not.toBe('no_match')
    expect(poolIds(a02Fused!.result)).toContain(linearVideo.id)

    const a03Clue = '想看漫威电影'
    const a03Parsed = videoThemeParsed(a03Clue, {
      contentTerms: ['想看漫威电影'],
      bridgeTerms: []
    })
    expect(a03Parsed.contentTerms).toContain('漫威')
    // 类型词「视频」须剥净；独立子体裁「电影」可保留，禁止粘在主题块上
    expect(a03Parsed.contentTerms.some(term => term.includes('视频'))).toBe(false)
    expect(a03Parsed.contentTerms.some(term => term.includes('电影') && term !== '电影')).toBe(
      false
    )

    const a03Fused = await fuseHybridMatches({
      displayClue: a03Clue,
      pairClue: a03Clue,
      items: [avengersVideo, themeSong, loreDoc],
      filterClue: a03Parsed.contentTerms.join(' '),
      parsed: a03Parsed,
      clueEmbeddingText: a03Parsed.contentTerms.join(' '),
      queryVector: marvelQuery,
      trace: createRecallFlowTrace('RecallFlow')
    })
    expect(a03Fused).not.toBeNull()
    expect(a03Fused!.result.outcome).not.toBe('no_match')
    expect(poolIds(a03Fused!.result)).toContain(avengersVideo.id)
  })
})

describe('视频单主题泛找 · 理解层 bridge 锚 + 纯语义 0.60', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    getWorkerApiAccessTokenMock.mockResolvedValue('test-token-video-semantic')
    getClueLlmCompleterMock.mockReturnValue(async () => ({ reply: 'ok', chips: [] }))
    applyStoredOutcomePairsToMatchesMock.mockImplementation(async matches => matches)
  })

  it('纯语义交付常量 = 0.60', () => {
    expect(HYBRID_PURE_SEMANTIC_DELIVERY_MIN_COSINE).toBe(0.6)
  })

  it('prompt 要求单主题泛找产出 ≥2 同文种标题向 bridge（非仅跨语言百科）', () => {
    const system = buildLlmParseClueMessages('clue').find(m => m.role === 'system')?.content ?? ''
    expect(system).toMatch(/bridgeTerms/)
    // 机制锚：单主题 + 下位/作品；硬约束同文种 ≥2；跨语言仅补充
    expect(system).toMatch(/hyponym|related|narrower|subordinate|instance|work/i)
    expect(system).toMatch(/single[- ]theme|one topic|type \+ one topic/i)
    expect(system).toMatch(/at least 2|≥\s*2|MUST include at least 2/i)
    expect(system).toMatch(/SAME language as the clue|same language as the clue/i)
    expect(system).toMatch(/title[- ]facing|appear verbatim|same-language title/i)
    expect(system).toMatch(
      /MUST NOT fill every slot|must not fill every slot|MUST NOT replace|must not replace/i
    )
    expect(system).toMatch(/encyclopedia|encyclopedic|discipline/i)
  })

  it('形态甲 · 上位主题→下位实例标题：≥2 关联 bridge 命中标题、余弦约 0.48（≥ corroborated 下限、< strong 亦可）仍出卡', async () => {
    // 构造词：植物学 → 标题「光合作用与叶绿体」（禁止只靠真机「数学/线性代数」）
    // cos 须 ≥ 0.45（corroborated 交付下限）；取 0.48 守住下限与 strong 之间
    const query = makeSeedUnitVector('clue-botany-theme', DIM)
    const hyponymVideo = videoBookmark({
      id: 'a1111111-bbbb-4ccc-8ddd-eeeeeeee0001',
      title: '光合作用与叶绿体',
      url: 'https://www.youtube.com/watch?v=photo-chloro',
      domain: 'www.youtube.com',
      embedding: makeVectorAtCosine(query, 0.48, 'photo-chloro')
    })
    const distractor = videoBookmark({
      id: 'a1111111-bbbb-4ccc-8ddd-eeeeeeee0002',
      title: 'Weekend cooking vlog',
      url: 'https://www.youtube.com/watch?v=cook-botany-neg',
      domain: 'www.youtube.com',
      embedding: makeVectorAtCosine(query, 0.35, 'cook-botany')
    })
    const clue = '找个讲植物学的视频看看'
    const parsed = videoThemeParsed(clue, {
      contentTerms: ['植物学'],
      // LLM 按新 prompt 产出下位/关联锚；两词均命中标题 → bridge≥2 过门（不依赖 strong）
      bridgeTerms: ['光合作用', '叶绿体', 'botany']
    })
    expect(parsed.contentTerms).toContain('植物学')
    expect(parsed.bridgeTerms).toEqual(expect.arrayContaining(['光合作用', '叶绿体', 'botany']))

    const fused = await fuseHybridMatches({
      displayClue: clue,
      pairClue: clue,
      items: [hyponymVideo, distractor],
      filterClue: '植物学 光合作用 叶绿体 botany video',
      parsed,
      clueEmbeddingText: '植物学 botany',
      queryVector: query,
      trace: createRecallFlowTrace('RecallFlow')
    })
    expect(fused).not.toBeNull()
    expect(fused!.result.outcome).not.toBe('no_match')
    expect(poolIds(fused!.result)).toContain(hyponymVideo.id)
    expect(poolIds(fused!.result)).not.toContain(distractor.id)
  })

  it('形态乙 · 系列名→作品名标题：零字面、余弦约 0.6103 走纯语义弱候选出卡', async () => {
    // 构造词：星战 → 标题「帝国反击战」（系列/品牌 vs 作品名）
    // 纯语义门槛 0.60；正例取扩样基线 0.6103
    const query = makeSeedUnitVector('clue-starwars-theme', DIM)
    const episodeVideo = videoBookmark({
      id: 'b2222222-cccc-4ddd-8eee-ffffffff0001',
      title: '帝国反击战',
      url: 'https://www.iqiyi.com/v_empire_strikes.html',
      domain: 'www.iqiyi.com',
      embedding: makeVectorAtCosine(query, 0.6103, 'empire-strikes')
    })
    const songBm = bookmark({
      id: 'b2222222-cccc-4ddd-8eee-ffffffff0002',
      title: '星战主题曲',
      url: 'https://music.163.com/song?id=starwars-theme',
      domain: 'music.163.com',
      tags: ['song'],
      embedding: makeVectorAtCosine(query, 0.58, 'starwars-song')
    })
    const clue = '想看星战电影'
    const parsed = videoThemeParsed(clue, {
      contentTerms: ['星战'],
      bridgeTerms: ['starwars']
    })
    // bridge/content 均不命中「帝国反击战」字面 → 靠纯语义出口
    expect(parsed.contentTerms).toContain('星战')

    const fused = await fuseHybridMatches({
      displayClue: clue,
      pairClue: clue,
      items: [episodeVideo, songBm],
      filterClue: '星战 starwars movie video',
      parsed,
      clueEmbeddingText: '星战 movie',
      queryVector: query,
      trace: createRecallFlowTrace('RecallFlow')
    })
    expect(fused).not.toBeNull()
    expect(fused!.result.outcome).toBe('need_a_clue')
    expect(fused!.result.topPick).toBeNull()
    expect(poolIds(fused!.result)).toContain(episodeVideo.id)
    expect(poolIds(fused!.result)).not.toContain(songBm.id)
  })

  it('负例三形态 + 近邻 0.5824：诚实空、假命中零（守 0.60 余量）', async () => {
    // 构造库与真机 NEG 同形态：库中无主题条目，仅弱近邻视频
    const cases = [
      {
        label: 'NEG-瓷器',
        clue: '那个讲宋代青瓷烧制的视频',
        contentTerms: ['宋代', '青瓷', '烧制'] as string[],
        cosine: 0.495
      },
      {
        label: 'NEG-机械表',
        clue: '我存的那个教人修怀表机芯的教程视频',
        contentTerms: ['怀表', '机芯'] as string[],
        cosine: 0.4828
      },
      {
        label: 'NEG-梯田',
        clue: '那个用航拍拍梯田的纪录片片段',
        contentTerms: ['航拍', '梯田'] as string[],
        cosine: 0.5173
      },
      {
        // 落在扩样错卡 0.5824 与阈值 0.60 之间：证明回退不吞近邻假命中
        label: 'NEG-近邻0.5824',
        clue: '那个讲深海热泉微生物的视频',
        contentTerms: ['深海', '热泉', '微生物'] as string[],
        cosine: 0.5824
      }
    ] as const

    for (const row of cases) {
      const query = makeSeedUnitVector(`clue-neg-${row.label}`, DIM)
      const unrelated = videoBookmark({
        id: `c3333333-dddd-4eee-8fff-${row.label.padStart(12, '0').slice(-12)}`,
        title: 'Random cooking vlog',
        url: `https://www.youtube.com/watch?v=neg-${row.label}`,
        domain: 'www.youtube.com',
        embedding: makeVectorAtCosine(query, row.cosine, `neg-${row.label}`)
      })
      const parsed = videoThemeParsed(row.clue, {
        contentTerms: [...row.contentTerms],
        bridgeTerms: []
      })
      const fused = await fuseHybridMatches({
        displayClue: row.clue,
        pairClue: row.clue,
        items: [unrelated],
        filterClue: `${row.contentTerms.join(' ')} video`,
        parsed,
        clueEmbeddingText: row.contentTerms.join(' '),
        queryVector: query,
        trace: createRecallFlowTrace('RecallFlow')
      })
      if (fused == null) {
        expect(fused, row.label).toBeNull()
      } else {
        expect(fused.result.outcome, row.label).toBe('no_match')
        expect(poolIds(fused.result), row.label).toHaveLength(0)
      }
    }
  })

  it('防回退：FZ-05 多词主题出卡；P-05 实体词 top；真 vague need_a_clue；歌曲不进视频', async () => {
    const philQuery = makeSeedUnitVector('clue-phil-fz05', DIM)
    const philVideo = videoBookmark({
      id: 'd4444444-eeee-4fff-8aaa-111111111111',
      title: '哲学论证是不是抬杠',
      url: 'https://www.youtube.com/watch?v=phil-fz05',
      domain: 'www.youtube.com',
      embedding: makeVectorAtCosine(philQuery, 0.64, 'phil-fz05')
    })
    const fzClue = '讲哲学论证是不是抬杠的视频'
    const fzParsed = videoThemeParsed(fzClue, {
      contentTerms: ['讲哲学论证是不是抬杠的视频'],
      bridgeTerms: []
    })
    expect(fzParsed.contentTerms.some(term => /哲学|抬杠/.test(term))).toBe(true)
    const fzFused = await fuseHybridMatches({
      displayClue: fzClue,
      pairClue: fzClue,
      items: [philVideo],
      filterClue: fzParsed.contentTerms.join(' '),
      parsed: fzParsed,
      clueEmbeddingText: fzParsed.contentTerms.join(' '),
      queryVector: philQuery,
      trace: createRecallFlowTrace('RecallFlow')
    })
    expect(fzFused).not.toBeNull()
    expect(fzFused!.result.outcome).not.toBe('no_match')
    expect(poolIds(fzFused!.result)).toContain(philVideo.id)

    const p05Query = makeSeedUnitVector('clue-iqiyi-four', DIM)
    const fourHeroes = videoBookmark({
      id: 'd4444444-eeee-4fff-8aaa-222222222222',
      title: '四大名捕',
      url: 'https://www.iqiyi.com/v_four_heroes.html',
      domain: 'www.iqiyi.com',
      embedding: makeVectorAtCosine(p05Query, 0.72, 'four-heroes')
    })
    const p05Clue = '爱奇艺上那部四人英雄电影'
    const p05Parsed = videoThemeParsed(p05Clue, {
      contentTerms: ['爱奇艺', '四人', '英雄'],
      bridgeTerms: ['iqiyi']
    })
    const p05Fused = await fuseHybridMatches({
      displayClue: p05Clue,
      pairClue: p05Clue,
      items: [fourHeroes],
      filterClue: '爱奇艺 四人 英雄 iqiyi movie',
      parsed: p05Parsed,
      clueEmbeddingText: '爱奇艺 四人 英雄 movie',
      queryVector: p05Query,
      trace: createRecallFlowTrace('RecallFlow')
    })
    expect(p05Fused).not.toBeNull()
    expect(p05Fused!.result.outcome).toBe('top_pick')
    expect(p05Fused!.result.topPick?.item.id).toBe(fourHeroes.id)

    const vague = parseRecallClue('那个东西', { nowMs: NOW_MS })
    const vagueFused = await fuseHybridMatches({
      displayClue: '那个东西',
      pairClue: '那个东西',
      items: [philVideo, fourHeroes],
      filterClue: '',
      parsed: vague,
      clueEmbeddingText: '那个东西',
      queryVector: makeSeedUnitVector('clue-vague', DIM),
      trace: createRecallFlowTrace('RecallFlow')
    })
    // 真 vague：无主题锚 → 诚实空或 need_a_clue 无乱出实体卡；不得 top_pick
    if (vagueFused != null) {
      expect(vagueFused.result.outcome).not.toBe('top_pick')
      if (vagueFused.result.outcome === 'need_a_clue') {
        // 允许弱提示，但不得把无关视频当主题命中硬交付为 top
        expect(vagueFused.result.topPick).toBeNull()
      }
    }

    const songQuery = makeSeedUnitVector('clue-song-guard', DIM)
    const songOnly = bookmark({
      id: 'd4444444-eeee-4fff-8aaa-333333333333',
      title: '漫威主题曲',
      url: 'https://music.163.com/song?id=marvel-guard',
      domain: 'music.163.com',
      tags: ['song'],
      embedding: makeVectorAtCosine(songQuery, 0.7, 'marvel-song-guard')
    })
    const songClue = '想看漫威电影'
    const songParsed = videoThemeParsed(songClue, {
      contentTerms: ['漫威'],
      bridgeTerms: ['marvel']
    })
    const songFused = await fuseHybridMatches({
      displayClue: songClue,
      pairClue: songClue,
      items: [songOnly],
      filterClue: '漫威 marvel movie',
      parsed: songParsed,
      clueEmbeddingText: '漫威 movie',
      queryVector: songQuery,
      trace: createRecallFlowTrace('RecallFlow')
    })
    if (songFused == null) {
      expect(songFused).toBeNull()
    } else {
      expect(poolIds(songFused.result)).not.toContain(songOnly.id)
      expect(songFused.result.outcome).toBe('no_match')
    }
  })
})
