/**
 * 纠错轮4/5：生产形态升维 — 全量级池 + LLM parsed + fuse 全链 + 裁决判空回落。
 * 纠错轮5（B）：1 词面强佐证非期望 + 期望语义载体 + 裁决 none → 回落相对出卡。
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { createBookmarkMemoryItem } from '@/core/memory/create-memory-item'
import type { MemoryItem } from '@/core/memory/memory-item'
import { applyLlmAdjudicationToResult } from '@/core/recall/adjudicate/apply-llm-adjudication'
import {
  applyBroadThemeBrowseNormalization,
  isBroadThemeBrowseClue
} from '@/core/recall/broad-theme-browse'
import { applyAscendRelativeFallbackAfterAdjudicate } from '@/core/recall/build-recall-result'
import {
  ASCEND_RELATIVE_BACKFILL_LIMIT,
  ASCEND_RELATIVE_SEMANTIC_DELIVERY_LIMIT,
  HYBRID_SEMANTIC_NEIGHBOR_LIMIT,
  HYBRID_STRONG_SEMANTIC_MIN_COSINE
} from '@/core/recall/hybrid-fusion'
import {
  buildFilterClueFromParsed,
  memoryItemMatchesObjectType,
  memoryItemMatchesObjectTypeForHardGate
} from '@/core/recall/orchestrate-keyword-recall'
import type { ParsedRecallClue } from '@/core/recall/parse-recall-clue-types'
import { applyDialogOperators } from '@/core/recall/recall-dialog-operators'
import type { RecallMatch, RecallResult } from '@/core/recall/recall-result'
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
  getWorkerApiAccessTokenMock: vi.fn(async () => 'tok-j6-ascend-prod'),
  getClueLlmCompleterMock: vi.fn(
    (): (() => Promise<{ reply: string; chips: never[] }>) | null => async () => ({
      reply: 'ok',
      chips: []
    })
  ),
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
const NOW_MS = Date.parse('2026-12-31T15:30:00.000Z')
const DIM = HYBRID_FAKE_EMBEDDING_DIM
const ASCEND_CLUE = "any frontend framework docs, doesn't matter which"

const LEXICAL_ID = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeee01'
const BELOW_FLOOR_ID = 'ffffffff-ffff-4fff-8fff-fffffffffff01'
const EXCLUDE_RESURRECT_ID = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeee99'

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
  tags?: string[]
  embedding: number[]
}): MemoryItem {
  const item = createBookmarkMemoryItem({
    ownerId: OWNER,
    sourceLocalProfileId: PROFILE,
    now: () => '2026-12-20T11:00:00.000Z',
    payload: { title: input.title, url: input.url },
    clues: { tags: input.tags ?? ['bookmark'] }
  })
  item.id = input.id
  item.clues.tags = input.tags ?? ['bookmark']
  delete item.clues.summary
  return withEmbedding(item, input.embedding)
}

function llmAscendParsed(objectTypes: 'article' | 'empty'): ParsedRecallClue {
  const proposal =
    objectTypes === 'article'
      ? {
          intent: 'recall' as const,
          objectTypes: ['article' as const],
          contentTerms: ['frontend', 'framework'],
          bridgeTerms: [] as string[],
          confidence: 'high' as const
        }
      : {
          intent: 'recall' as const,
          objectTypes: [] as [],
          contentTerms: ['frontend', 'framework'],
          bridgeTerms: [] as string[],
          confidence: 'high' as const
        }
  let parsed = mapLlmProposalToParsedClue(ASCEND_CLUE, proposal, NOW_MS)
  parsed = applyDialogOperators(ASCEND_CLUE, parsed, null)
  if (isBroadThemeBrowseClue(parsed, ASCEND_CLUE)) {
    parsed = applyBroadThemeBrowseNormalization(parsed, ASCEND_CLUE)
  }
  return parsed
}

function buildProdScalePool(queryVector: number[]): {
  items: MemoryItem[]
  expectedIds: string[]
  expectedCos: Map<string, number>
  songIds: string[]
  lexicalId: string
} {
  // 纠错轮5：期望 cos 0.44–0.48（VM 实测量级）；词面强佐证非期望 cos≈0.39
  const expected = [
    {
      id: 'dddddddd-dddd-4ddd-8ddd-ddddddddd901',
      title: 'CSS overscroll-behavior',
      url: 'https://developer.mozilla.org/en-US/docs/Web/CSS/overscroll-behavior',
      cos: 0.469
    },
    {
      id: 'dddddddd-dddd-4ddd-8ddd-ddddddddd902',
      title: 'Ant Design - Components - Tabs',
      url: 'https://ant.design/components/tabs',
      cos: 0.445
    },
    {
      id: 'dddddddd-dddd-4ddd-8ddd-ddddddddd903',
      title: 'CSS anchor positioning',
      url: 'https://developer.chrome.com/blog/anchor-positioning-api',
      cos: 0.476
    }
  ]
  for (const row of expected) {
    expect(row.cos).toBeLessThan(HYBRID_STRONG_SEMANTIC_MIN_COSINE)
    expect(row.cos).toBeGreaterThanOrEqual(0.44)
    expect(row.cos).toBeLessThanOrEqual(0.48)
  }
  const expectedItems = expected.map(row => {
    const item = bookmark({
      id: row.id,
      title: row.title,
      url: row.url,
      tags: ['bookmark'],
      embedding: makeVectorAtCosine(queryVector, row.cos, `exp-${row.id.slice(-3)}`)
    })
    expect(memoryItemMatchesObjectType(item, 'article')).toBe(false)
    expect(memoryItemMatchesObjectTypeForHardGate(item, 'article')).toBe(true)
    return item
  })

  // 1 条词面强佐证非期望：标题含 framework，cos≈0.39（低于期望、可过相对下限）
  const lexicalItem = bookmark({
    id: LEXICAL_ID,
    title: 'Lyric creation framework notes',
    url: 'https://example.org/lyric-creation-framework',
    tags: ['bookmark'],
    embedding: makeVectorAtCosine(queryVector, 0.394, 'lexical-fw')
  })
  expect(memoryItemMatchesObjectTypeForHardGate(lexicalItem, 'article')).toBe(true)

  const belowFloor = bookmark({
    id: BELOW_FLOOR_ID,
    title: 'Quiet article below floor',
    url: 'https://notes.example.org/below-floor',
    tags: ['bookmark'],
    embedding: makeVectorAtCosine(queryVector, 0.2, 'below-floor')
  })

  const distractors: MemoryItem[] = []
  const songIds: string[] = []
  for (let i = 0; i < 28; i++) {
    distractors.push(
      bookmark({
        id: `aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaab${String(i).padStart(3, '0')}`,
        title: `Frontend tips volume ${i}`,
        url: `https://noise.example.org/frontend-tips-${i}`,
        tags: ['code'],
        embedding: makeVectorAtCosine(queryVector, 0.45 + (i % 10) * 0.01, `kw-${i}`)
      })
    )
  }
  for (let i = 0; i < 20; i++) {
    const id = `bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbb${String(i).padStart(3, '0')}`
    songIds.push(id)
    distractors.push(
      bookmark({
        id,
        title: `Unrelated high-cos song ${i}`,
        url: `https://music.example.org/track-${i}`,
        tags: ['song'],
        embedding: makeVectorAtCosine(queryVector, 0.72 - i * 0.005, `song-${i}`)
      })
    )
  }
  for (let i = 0; i < 10; i++) {
    distractors.push(
      bookmark({
        id: `cccccccc-cccc-4ccc-8ccc-ccccccccc${String(i).padStart(3, '0')}`,
        title: `Low noise note ${i}`,
        url: `https://notes.example.org/n-${i}`,
        tags: ['bookmark'],
        embedding: makeVectorAtCosine(queryVector, 0.15 + i * 0.005, `low-${i}`)
      })
    )
  }
  const items = [...expectedItems, lexicalItem, belowFloor, ...distractors]
  expect(items.length).toBeGreaterThanOrEqual(60)
  expect(ASCEND_RELATIVE_BACKFILL_LIMIT).toBe(ASCEND_RELATIVE_SEMANTIC_DELIVERY_LIMIT * 2)
  return {
    items,
    expectedIds: expected.map(row => row.id),
    expectedCos: new Map(expected.map(row => [row.id, row.cos])),
    songIds,
    lexicalId: LEXICAL_ID
  }
}

function deliveredIds(result: RecallResult): string[] {
  return [
    ...(result.topPick ? [result.topPick.item.id] : []),
    ...result.alsoPossible.map(m => m.item.id)
  ]
}

describe('fuseHybridMatches · 纠错轮5 生产形态升维（裁决回落）', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    getWorkerApiAccessTokenMock.mockResolvedValue('tok-j6-ascend-prod')
    getClueLlmCompleterMock.mockReturnValue(async () => ({ reply: 'ok', chips: [] }))
  })

  it('B：词面 groups 非空 + 裁决判空 → 修复前诚实空；回落后期望出卡', async () => {
    const queryVector = makeSeedUnitVector('j6-ascend-prod-c5', DIM)
    const { items, expectedIds, songIds, lexicalId } = buildProdScalePool(queryVector)
    expect(HYBRID_SEMANTIC_NEIGHBOR_LIMIT).toBeGreaterThan(0)

    const parsed = llmAscendParsed('article')
    expect(parsed.dialogOperators).toContain('ascend_widen')

    const fused = await fuseHybridMatches({
      displayClue: ASCEND_CLUE,
      pairClue: ASCEND_CLUE,
      items,
      filterClue: buildFilterClueFromParsed(parsed),
      parsed,
      clueEmbeddingText: 'frontend framework docs',
      queryVector,
      trace: createRecallFlowTrace('RecallFlow'),
      nowMs: NOW_MS
    })
    expect(fused).not.toBeNull()
    const a0 = fused!.result
    const fallback = fused!.ascendRelativeFallback
    expect(fallback).not.toBeNull()
    expect(fallback!.outcome).toBe('need_a_clue')
    expect(fallback!.topPick).toBeNull()
    expect(expectedIds.some(id => deliveredIds(fallback!).includes(id))).toBe(true)
    expect(fallback!.alsoPossible.length).toBeLessThanOrEqual(
      ASCEND_RELATIVE_SEMANTIC_DELIVERY_LIMIT
    )
    expect(fallback!.alsoPossible.every(m => m.matchedFields.includes('embedding'))).toBe(true)

    // 生产形态：词面强佐证使 groups 非空 → a0 常为 top_pick / 非空邻域（相对路径未独占交付）
    const a0Ids = deliveredIds(a0)
    expect(a0Ids.length).toBeGreaterThan(0)

    // 裁决判空（verdict=none）→ 修复前诚实空（实测）
    const pool: RecallMatch[] = [...(a0.topPick ? [a0.topPick] : []), ...a0.alsoPossible]
    const emptied = applyLlmAdjudicationToResult(a0, pool, {
      mode: 'topic',
      verdict: 'none',
      verdictConsistent: true,
      candidates: pool.map(match => ({
        id: match.item.id,
        judgment: 'unrelated' as const,
        reason: 'not the intended docs'
      }))
    })
    expect(emptied.outcome).toBe('no_match')
    expect(deliveredIds(emptied)).toHaveLength(0)

    // 非 ascend 不得回落
    const noAscendRecover = applyAscendRelativeFallbackAfterAdjudicate(emptied, fallback, {
      ascendWiden: false
    })
    expect(noAscendRecover.outcome).toBe('no_match')

    // 回落后出卡
    const recovered = applyAscendRelativeFallbackAfterAdjudicate(emptied, fallback, {
      ascendWiden: true
    })
    expect(recovered.outcome).toBe('need_a_clue')
    expect(recovered.topPick).toBeNull()
    const recoveredIds = deliveredIds(recovered)
    expect(expectedIds.some(id => recoveredIds.includes(id))).toBe(true)
    expect(recoveredIds.length).toBeLessThanOrEqual(ASCEND_RELATIVE_SEMANTIC_DELIVERY_LIMIT)
    // 负例：高 cos 非载体 song id 不得出现
    for (const songId of songIds) {
      expect(recoveredIds.includes(songId), songId).toBe(false)
    }
    // 低于下限载体不出
    expect(recoveredIds.includes(BELOW_FLOOR_ID)).toBe(false)
    // 词面非期望可在相对池按 cos 名次出现，但不得升 top_pick
    expect(recovered.topPick).toBeNull()
    if (recoveredIds.includes(lexicalId)) {
      const lex = recovered.alsoPossible.find(m => m.item.id === lexicalId)
      expect(lex?.matchedFields).toEqual(['embedding'])
    }
  })

  it('emptyTypes + completer 缺席：回落仍可达；负例 D / 无 ascend', async () => {
    const queryVector = makeSeedUnitVector('j6-ascend-prod-c5b', DIM)
    const { items, expectedIds } = buildProdScalePool(queryVector)
    getClueLlmCompleterMock.mockReturnValue(null)

    const parsed = llmAscendParsed('empty')
    expect(parsed.dialogOperators).toContain('ascend_widen')
    const fused = await fuseHybridMatches({
      displayClue: ASCEND_CLUE,
      pairClue: ASCEND_CLUE,
      items,
      filterClue: buildFilterClueFromParsed(parsed),
      parsed,
      clueEmbeddingText: 'frontend framework docs',
      queryVector,
      trace: createRecallFlowTrace('RecallFlow'),
      nowMs: NOW_MS
    })
    expect(fused?.ascendRelativeFallback).not.toBeNull()
    expect(expectedIds.some(id => deliveredIds(fused!.ascendRelativeFallback!).includes(id))).toBe(
      true
    )

    // 无 ascend
    const noAscendClue = 'React concurrent rendering docs'
    let noAscendParsed = mapLlmProposalToParsedClue(
      noAscendClue,
      {
        intent: 'recall',
        objectTypes: ['article'],
        contentTerms: ['react', 'concurrent', 'rendering'],
        bridgeTerms: [],
        confidence: 'high'
      },
      NOW_MS
    )
    noAscendParsed = applyDialogOperators(noAscendClue, noAscendParsed, null)
    expect(noAscendParsed.dialogOperators ?? []).not.toContain('ascend_widen')
    const noAscendFused = await fuseHybridMatches({
      displayClue: noAscendClue,
      pairClue: noAscendClue,
      items,
      filterClue: buildFilterClueFromParsed(noAscendParsed),
      parsed: noAscendParsed,
      clueEmbeddingText: noAscendClue,
      queryVector,
      trace: createRecallFlowTrace('RecallFlow'),
      nowMs: NOW_MS
    })
    expect(noAscendFused?.ascendRelativeFallback ?? null).toBeNull()
    expect(expectedIds.some(id => deliveredIds(noAscendFused!.result).includes(id))).toBe(false)

    // D 组 expect_empty
    const dClue = 'quantum chromodynamics lattice notes'
    let dParsed = mapLlmProposalToParsedClue(
      dClue,
      {
        intent: 'recall',
        objectTypes: ['article'],
        contentTerms: ['quantum', 'chromodynamics', 'lattice'],
        bridgeTerms: [],
        confidence: 'high'
      },
      NOW_MS
    )
    dParsed = applyDialogOperators(dClue, dParsed, null)
    expect(dParsed.dialogOperators ?? []).not.toContain('ascend_widen')
    const dFused = await fuseHybridMatches({
      displayClue: dClue,
      pairClue: dClue,
      items,
      filterClue: buildFilterClueFromParsed(dParsed),
      parsed: dParsed,
      clueEmbeddingText: dClue,
      queryVector,
      trace: createRecallFlowTrace('RecallFlow'),
      nowMs: NOW_MS
    })
    expect(dFused?.ascendRelativeFallback ?? null).toBeNull()
    expect(deliveredIds(dFused!.result).some(id => expectedIds.includes(id))).toBe(false)
  })

  it('硬滤：excludeContentTerms 条目经回填不复活', async () => {
    const queryVector = makeSeedUnitVector('j6-ascend-prod-c5-ex', DIM)
    const { items, expectedIds } = buildProdScalePool(queryVector)
    const excluded = bookmark({
      id: EXCLUDE_RESURRECT_ID,
      title: 'Forbidden framework article reserved',
      url: 'https://exclude.example.org/forbidden-framework',
      tags: ['bookmark'],
      embedding: makeVectorAtCosine(queryVector, 0.47, 'exclude-fw')
    })
    // 保证硬过 article，且词面可被 exclude 命中
    expect(memoryItemMatchesObjectTypeForHardGate(excluded, 'article')).toBe(true)

    const parsed = {
      ...llmAscendParsed('article'),
      excludeContentTerms: ['forbidden']
    }
    const fused = await fuseHybridMatches({
      displayClue: ASCEND_CLUE,
      pairClue: ASCEND_CLUE,
      items: [...items, excluded],
      filterClue: buildFilterClueFromParsed(parsed),
      parsed,
      clueEmbeddingText: 'frontend framework docs',
      queryVector,
      trace: createRecallFlowTrace('RecallFlow'),
      nowMs: NOW_MS
    })
    const fallbackIds = deliveredIds(fused!.ascendRelativeFallback!)
    expect(fallbackIds.includes(EXCLUDE_RESURRECT_ID)).toBe(false)
    expect(expectedIds.some(id => fallbackIds.includes(id))).toBe(true)
  })
})
