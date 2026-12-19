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
    ...(input.tags ? { clues: { tags: input.tags } } : {})
  })
  return withEmbedding({ ...item, id: input.id }, input.embedding)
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

  it('单 bridge 强语义：Marvel/Math 英文标题余弦约 0.72 出卡；黑洞+blackout 约 0.15 仍空', async () => {
    const marvelQuery = makeSeedUnitVector('clue-marvel-theme', DIM)
    const mathQuery = makeSeedUnitVector('clue-math-theme', DIM)
    const marvelVideo = bookmark({
      id: 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeee0001',
      title: 'Marvel Studios Avengers Trailer',
      url: 'https://www.youtube.com/watch?v=marvel-trailer',
      domain: 'www.youtube.com',
      embedding: makeVectorAtCosine(marvelQuery, 0.72, 'marvel-video')
    })
    const mathVideo = bookmark({
      id: 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeee0002',
      title: 'The Map of Mathematics',
      url: 'https://www.youtube.com/watch?v=map-of-math',
      domain: 'www.youtube.com',
      embedding: makeVectorAtCosine(mathQuery, 0.72, 'math-video')
    })
    const blackoutVideo = bookmark({
      id: 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeee0003',
      title: 'PTO blackout dates',
      url: 'https://www.youtube.com/watch?v=blackout-hr',
      domain: 'www.youtube.com',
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
      items: [blackoutVideo],
      filterClue: '黑洞 blackout video',
      parsed: holeParsed,
      clueEmbeddingText: '黑洞 blackout',
      queryVector: makeSeedUnitVector('clue-blackhole', DIM),
      trace: createRecallFlowTrace('RecallFlow')
    })
    // 弱余弦不得靠单 bridge 出卡；fuse 可 null（降级）或诚实 no_match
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
    const iqiyiVideo = bookmark({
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
    const negVideo = bookmark({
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
    const linearVideo = bookmark({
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
    const avengersVideo = bookmark({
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
    expect(a03Parsed.contentTerms.some(term => /电影|视频/.test(term))).toBe(false)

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
