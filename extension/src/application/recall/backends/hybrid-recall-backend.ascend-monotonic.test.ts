/**
 * J6：hybrid 真池 ascend ⊇ baseline 配对单调 + 纯语义出口证据。
 * 夹具标题/摘要禁 frontend/framework 字面；cos≥0.60。
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { createBookmarkMemoryItem } from '@/core/memory/create-memory-item'
import type { MemoryItem } from '@/core/memory/memory-item'
import {
  applyBroadThemeBrowseNormalization,
  isBroadThemeBrowseClue
} from '@/core/recall/broad-theme-browse'
import { buildFilterClueFromParsed } from '@/core/recall/orchestrate-keyword-recall'
import { parseRecallClue } from '@/core/recall/parse-recall-clue'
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
  getWorkerApiAccessTokenMock: vi.fn(async () => 'tok-j6-ascend-mono'),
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
const NOW_MS = Date.parse('2026-12-31T15:30:00.000Z')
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

function articleBookmark(input: {
  id: string
  title: string
  url: string
  summary: string
  embedding: number[]
}): MemoryItem {
  const item = createBookmarkMemoryItem({
    ownerId: OWNER,
    sourceLocalProfileId: PROFILE,
    now: () => '2026-12-20T11:00:00.000Z',
    payload: { title: input.title, url: input.url },
    clues: { tags: ['article'], summary: input.summary }
  })
  item.id = input.id
  item.clues.tags = ['article']
  item.clues.summary = input.summary
  // 禁字面：夹具正文不得含 frontend / framework（与真实库形态一致）
  const blob = `${input.title} ${input.summary}`.toLowerCase()
  if (/\bfrontend\b/.test(blob) || /\bframework\b/.test(blob)) {
    throw new Error(`fixture 含禁字面: ${input.id}`)
  }
  return withEmbedding(item, input.embedding)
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

describe('fuseHybridMatches · J6 ascend 真池单调', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    getWorkerApiAccessTokenMock.mockResolvedValue('tok-j6-ascend-mono')
    getClueLlmCompleterMock.mockReturnValue(async () => ({ reply: 'ok', chips: [] }))
  })

  it('ascend vs 无算子同池：交付 ⊇；纯语义出口触发（cos≥0.60 · 无 frontend/framework 字面）', async () => {
    const queryVector = makeSeedUnitVector('j6-ascend-mono-query', DIM)
    const ant = articleBookmark({
      id: 'dddddddd-dddd-4ddd-8ddd-ddddddddd801',
      title: 'Ant Design - Components - Button',
      url: 'https://ant.design/components/button',
      summary: 'Button component API for Ant Design UI library',
      embedding: makeVectorAtCosine(queryVector, 0.65, 'ant-j6')
    })
    const mdn = articleBookmark({
      id: 'dddddddd-dddd-4ddd-8ddd-ddddddddd802',
      title: 'MDN - CSS overscroll-behavior',
      url: 'https://developer.mozilla.org/en-US/docs/Web/CSS/overscroll-behavior',
      summary: 'CSS overscroll behavior documentation',
      embedding: makeVectorAtCosine(queryVector, 0.62, 'mdn-j6')
    })
    const items = [ant, mdn]

    const ascendClue = "any frontend framework docs, doesn't matter which"
    let ascendParsed = parseRecallClue(ascendClue, { nowMs: NOW_MS })
    expect(ascendParsed.dialogOperators).toContain('ascend_widen')
    if (isBroadThemeBrowseClue(ascendParsed, ascendClue)) {
      ascendParsed = applyBroadThemeBrowseNormalization(ascendParsed, ascendClue)
    }
    expect(ascendParsed.typeAnchor).toBeUndefined()

    const baseClue = 'frontend framework docs'
    const baseParsed = parseRecallClue(baseClue, { nowMs: NOW_MS })

    const ascendFused = await fuseHybridMatches({
      displayClue: ascendClue,
      pairClue: ascendClue,
      items,
      filterClue: buildFilterClueFromParsed(ascendParsed),
      parsed: ascendParsed,
      clueEmbeddingText: 'frontend framework docs',
      queryVector,
      trace: createRecallFlowTrace('RecallFlow'),
      nowMs: NOW_MS
    })
    const baseFused = await fuseHybridMatches({
      displayClue: baseClue,
      pairClue: baseClue,
      items,
      filterClue: buildFilterClueFromParsed(baseParsed),
      parsed: baseParsed,
      clueEmbeddingText: 'frontend framework docs',
      queryVector,
      trace: createRecallFlowTrace('RecallFlow'),
      nowMs: NOW_MS
    })

    expect(ascendFused).not.toBeNull()
    expect(baseFused).not.toBeNull()

    const ascendIds = poolIds(ascendFused!.result)
    const baseIds = poolIds(baseFused!.result)
    for (const id of baseIds) {
      expect(ascendIds).toContain(id)
    }
    // 期望条目经纯语义出口进 need_a_clue（永不 top_pick）
    expect(ascendFused!.result.outcome).toBe('need_a_clue')
    expect(ascendFused!.result.topPick).toBeNull()
    expect(ascendIds).toEqual(expect.arrayContaining([ant.id, mdn.id]))
    const semanticOnlyCount = [
      ...(ascendFused!.result.topPick ? [ascendFused!.result.topPick] : []),
      ...ascendFused!.result.alsoPossible
    ].filter(m => m.matchedFields.includes('semantic_only')).length
    expect(semanticOnlyCount).toBeGreaterThanOrEqual(2)
    // completer 在场 → allowPureSemanticDelivery 生产解锁
    expect(getClueLlmCompleterMock).toHaveBeenCalled()
  })
})
