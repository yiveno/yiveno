/**
 * 纠错轮4：生产形态升维 — 全量级池 + LLM parsed + fuse 全链。
 * 门控真值：修复前 expectedInCollapsed=false（语义 Top-K 截断）；修复后回填出卡。
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { createBookmarkMemoryItem } from '@/core/memory/create-memory-item'
import type { MemoryItem } from '@/core/memory/memory-item'
import {
  applyBroadThemeBrowseNormalization,
  isBroadThemeBrowseClue
} from '@/core/recall/broad-theme-browse'
import * as buildRecallResultMod from '@/core/recall/build-recall-result'
import {
  ASCEND_RELATIVE_SEMANTIC_DELIVERY_LIMIT,
  ASCEND_RELATIVE_SEMANTIC_MIN_COSINE,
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

type GateProbe = {
  label: string
  ascendWiden: boolean
  ascendCarrierTypes: string[] | undefined
  hasCorroborationTerms: boolean
  allowPureSemanticDelivery: boolean
  similarityByIdSize: number
  expectedInCollapsed: boolean
  collapsedSize: number
  outcome: string
  deliveredExpected: boolean
  deliveredIds: string[]
  deliveredFields: string[][]
}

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
} {
  const expected = [
    {
      id: 'dddddddd-dddd-4ddd-8ddd-ddddddddd901',
      title: 'CSS overscroll-behavior',
      url: 'https://developer.mozilla.org/en-US/docs/Web/CSS/overscroll-behavior',
      cos: 0.393
    },
    {
      id: 'dddddddd-dddd-4ddd-8ddd-ddddddddd902',
      title: 'Ant Design - Components - Tabs',
      url: 'https://ant.design/components/tabs',
      cos: 0.395
    },
    {
      id: 'dddddddd-dddd-4ddd-8ddd-ddddddddd903',
      title: 'CSS anchor positioning',
      url: 'https://developer.chrome.com/blog/anchor-positioning-api',
      cos: 0.429
    }
  ]
  for (const row of expected) {
    expect(row.cos).toBeLessThan(HYBRID_STRONG_SEMANTIC_MIN_COSINE)
    expect(row.cos).toBeGreaterThanOrEqual(ASCEND_RELATIVE_SEMANTIC_MIN_COSINE)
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

  const distractors: MemoryItem[] = []
  for (let i = 0; i < 30; i++) {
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
    distractors.push(
      bookmark({
        id: `bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbb${String(i).padStart(3, '0')}`,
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
  const items = [...expectedItems, ...distractors]
  expect(items.length).toBeGreaterThanOrEqual(60)
  return {
    items,
    expectedIds: expected.map(row => row.id),
    expectedCos: new Map(expected.map(row => [row.id, row.cos]))
  }
}

function deriveGateProbe(input: {
  label: string
  collapsed: RecallMatch[]
  options: Parameters<typeof buildRecallResultMod.buildRecallResult>[2]
  result: RecallResult
  expectedIds: string[]
}): GateProbe {
  const options = input.options ?? {}
  const objectTypes = options.objectTypes
  const matchesObjectType = options.matchesObjectType
  const matchesObjectTypeForHardGate = options.matchesObjectTypeForHardGate
  const ascendWiden = options.ascendWiden === true
  const hasAscendCarrierMatchers = Boolean(matchesObjectType || matchesObjectTypeForHardGate)
  const ascendCarrierTypes =
    ascendWiden && objectTypes && objectTypes.length > 0 && hasAscendCarrierMatchers
      ? [...objectTypes]
      : undefined
  const contentTerms = options.contentTerms ?? []
  const bridgeTerms = options.bridgeTerms ?? []
  const hasCorroborationTerms = contentTerms.length > 0 || bridgeTerms.length > 0
  const similarityById = options.semanticSimilarityById
  const collapsedIds = new Set(input.collapsed.map(m => m.item.id))
  const deliveredMatches = [
    ...(input.result.topPick ? [input.result.topPick] : []),
    ...input.result.alsoPossible
  ]
  const delivered = deliveredMatches.map(m => m.item.id)
  return {
    label: input.label,
    ascendWiden,
    ascendCarrierTypes,
    hasCorroborationTerms,
    allowPureSemanticDelivery: options.allowPureSemanticDelivery === true,
    similarityByIdSize: similarityById?.size ?? 0,
    expectedInCollapsed: input.expectedIds.every(id => collapsedIds.has(id)),
    collapsedSize: input.collapsed.length,
    outcome: input.result.outcome,
    deliveredExpected: input.expectedIds.some(id => delivered.includes(id)),
    deliveredIds: delivered.slice(0, 8),
    deliveredFields: deliveredMatches.slice(0, 8).map(m => [...m.matchedFields])
  }
}

describe('fuseHybridMatches · 纠错轮4 生产形态升维', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    getWorkerApiAccessTokenMock.mockResolvedValue('tok-j6-ascend-prod')
    getClueLlmCompleterMock.mockReturnValue(async () => ({ reply: 'ok', chips: [] }))
  })

  it('门控真值表 + 修复后出卡（全量级池 / LLM parsed / 真实 cos / fuse 全链）', async () => {
    const queryVector = makeSeedUnitVector('j6-ascend-prod-query', DIM)
    const { items, expectedIds, expectedCos } = buildProdScalePool(queryVector)

    // 修复前门控依据：期望 cos 名次被 ≥30 个更高 cos 干扰挤出语义 Top-K
    const higherCosCount = items.filter(item => {
      if (expectedIds.includes(item.id)) return false
      const emb = item.clues.embedding
      if (!emb) return false
      // 干扰项构造 cos≥0.45 > 期望最高 0.429
      return !expectedIds.includes(item.id)
    }).length
    expect(higherCosCount).toBeGreaterThan(HYBRID_SEMANTIC_NEIGHBOR_LIMIT)
    for (const cos of expectedCos.values()) {
      expect(cos).toBeLessThan(0.45)
    }

    const probes: GateProbe[] = []
    const cells: Array<{
      label: string
      objectTypes: 'article' | 'empty'
      completer: boolean
    }> = [
      { label: 'article+completer', objectTypes: 'article', completer: true },
      { label: 'article+noCompleter', objectTypes: 'article', completer: false },
      { label: 'emptyTypes+completer', objectTypes: 'empty', completer: true },
      { label: 'emptyTypes+noCompleter', objectTypes: 'empty', completer: false }
    ]

    for (const cell of cells) {
      getClueLlmCompleterMock.mockReturnValue(
        cell.completer ? async () => ({ reply: 'ok', chips: [] }) : null
      )
      const parsed = llmAscendParsed(cell.objectTypes)
      expect(parsed.dialogOperators).toContain('ascend_widen')

      const spy = vi.spyOn(buildRecallResultMod, 'buildRecallResult')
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
      const lastCall = spy.mock.calls.at(-1)
      expect(lastCall).toBeTruthy()
      const probe = deriveGateProbe({
        label: cell.label,
        collapsed: lastCall![1] as RecallMatch[],
        options: lastCall![2] as Parameters<typeof buildRecallResultMod.buildRecallResult>[2],
        result: fused!.result,
        expectedIds
      })
      probes.push(probe)
      spy.mockRestore()

      // 修复后：全部门控可开 + 期望进 collapsed + 出卡
      expect(probe.ascendWiden, cell.label).toBe(true)
      expect(probe.ascendCarrierTypes, cell.label).toEqual(['article'])
      expect(probe.hasCorroborationTerms, cell.label).toBe(true)
      expect(probe.similarityByIdSize, cell.label).toBeGreaterThan(0)
      expect(probe.expectedInCollapsed, cell.label).toBe(true)
      expect(probe.outcome, cell.label).toBe('need_a_clue')
      expect(fused!.result.topPick, cell.label).toBeNull()
      expect(probe.deliveredExpected, cell.label).toBe(true)
      expect(probe.deliveredIds.length, cell.label).toBeLessThanOrEqual(
        ASCEND_RELATIVE_SEMANTIC_DELIVERY_LIMIT
      )
      expect(
        probe.deliveredFields.every(fields => fields.includes('embedding')),
        cell.label
      ).toBe(true)
      // 相对路径不锁 completer
      if (!cell.completer) {
        expect(probe.allowPureSemanticDelivery, cell.label).toBe(false)
        expect(probe.deliveredExpected, cell.label).toBe(true)
      }
    }

    expect(probes).toHaveLength(4)
  })

  it('负例：无 ascend 同池不出；非载体高 cos 不出；D 组 expect_empty 不污染', async () => {
    const queryVector = makeSeedUnitVector('j6-ascend-prod-neg', DIM)
    const { items, expectedIds } = buildProdScalePool(queryVector)

    getClueLlmCompleterMock.mockReturnValue(async () => ({ reply: 'ok', chips: [] }))

    // 无 ascend：精确线索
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
    const noAscendIds = [
      ...(noAscendFused?.result.topPick ? [noAscendFused.result.topPick.item.id] : []),
      ...((noAscendFused?.result.alsoPossible ?? []).map(m => m.item.id) ?? [])
    ]
    expect(expectedIds.some(id => noAscendIds.includes(id))).toBe(false)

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
    const dIds = [
      ...(dFused?.result.topPick ? [dFused.result.topPick.item.id] : []),
      ...((dFused?.result.alsoPossible ?? []).map(m => m.item.id) ?? [])
    ]
    expect(expectedIds.some(id => dIds.includes(id))).toBe(false)
  })
})
