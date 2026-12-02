/**
 * Dreaming 命题复用评测 · 确定性单测（指标 / 过期伤害 / 错误命题位移 / 语义候选入集）。
 */

import { describe, expect, it } from 'vitest'

import { DREAMING_SCHEMA_VERSION } from '@/core/dreaming/dreaming-constants'
import { createTextExcerptMemoryItem } from '@/core/memory/create-memory-item'
import type { MemoryItem } from '@/core/memory/memory-item'
import { buildNoteMatchSet, findNoteMatchesForQuery } from '@/core/recall/note-match'
import {
  buildMemoryNoteId,
  type MemoryNoteRecord
} from '@/infrastructure/indexeddb/memory-notes-types'

import { HYBRID_FAKE_EMBEDDING_DIM, makeFakeEmbedding } from '../hybrid-fake-embedding'
import {
  buildLiteralNoteMatchSetForTask,
  computePairMetrics,
  filterNoteMatchSetByVariant,
  judgeAllPositiveGuard,
  judgeDreamingReuseVerdict,
  mcnemarExactTwoSidedP,
  measureAllPositiveCorrectDisplacement,
  measureAllPositiveWrongChurn,
  measureExpiredHarm,
  measureNegativePropositionFalseHit,
  measureWrongPropositionHarm
} from './run-dreaming-reuse-eval'
import type { NoteProvenance } from '@/core/recall/recall-result'
import type { Stage2Task } from '../clue-chain/stage2/types'

const OWNER_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const PROFILE_ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
const SOURCE_ID = '11111111-1111-4111-8111-111111111201'
const UPDATED_AT = '2026-11-10T12:00:00.000Z'
const NOW_MS = Date.parse('2026-11-28T12:00:00Z')

function makeExcerpt(): MemoryItem {
  const base = createTextExcerptMemoryItem({
    ownerId: OWNER_ID,
    sourceLocalProfileId: PROFILE_ID,
    payload: {
      sourceUrl: 'https://example.com/dreaming-reuse',
      selectedText:
        'Wasm bundle size drops sharply with link-time optimization for release builds.',
      pageTitle: 'Wasm LTO notes',
      domain: 'example.com'
    },
    now: () => UPDATED_AT
  })
  return {
    ...base,
    id: SOURCE_ID,
    createdAt: UPDATED_AT,
    updatedAt: UPDATED_AT
  }
}

function makeNote(input: {
  text: string
  sourceQuote: string
  topicAnchor?: string[]
  sourceUpdatedAt?: string
  index?: number
}): MemoryNoteRecord {
  const sourceUpdatedAt = input.sourceUpdatedAt ?? UPDATED_AT
  return {
    id: buildMemoryNoteId(OWNER_ID, SOURCE_ID, input.index ?? 0),
    ownerId: OWNER_ID,
    sourceMemoryItemId: SOURCE_ID,
    sourceType: 'text_excerpt',
    text: input.text,
    sourceQuote: input.sourceQuote,
    topicAnchor: input.topicAnchor ?? ['wasm', 'bundle size'],
    dreamRunId: 'user-sim-dreaming-frozen',
    version: 1,
    schemaVersion: DREAMING_SCHEMA_VERSION,
    sourceUpdatedAt,
    createdAt: sourceUpdatedAt,
    updatedAt: sourceUpdatedAt
  }
}

describe('dreaming-reuse-eval · 指标', () => {
  it('computePairMetrics：Δhit@1 / 回归率 / discordant', () => {
    const metrics = computePairMetrics([
      {
        offHitAt1: true,
        onHitAt1: true,
        offHitAt5: true,
        onHitAt5: true,
        wrongTop1Off: false,
        wrongTop1On: false
      },
      {
        offHitAt1: false,
        onHitAt1: true,
        offHitAt5: true,
        onHitAt5: true,
        wrongTop1Off: true,
        wrongTop1On: false
      },
      {
        offHitAt1: true,
        onHitAt1: false,
        offHitAt5: true,
        onHitAt5: false,
        wrongTop1Off: false,
        wrongTop1On: true
      },
      {
        offHitAt1: false,
        onHitAt1: false,
        offHitAt5: false,
        onHitAt5: false,
        wrongTop1Off: true,
        wrongTop1On: true
      }
    ])
    expect(metrics.n).toBe(4)
    expect(metrics.hitAt1Off).toBe(0.5)
    expect(metrics.hitAt1On).toBe(0.5)
    expect(metrics.deltaHitAt1).toBe(0)
    expect(metrics.regressionRate).toBe(0.5)
    expect(metrics.discordant).toEqual({ offOnly: 1, onOnly: 1 })
    expect(metrics.mcnemarExactP).toBe(mcnemarExactTwoSidedP(1, 1))
  })

  it('mcnemarExactTwoSidedP：discordant 空 → 1；对称双侧', () => {
    expect(mcnemarExactTwoSidedP(0, 0)).toBe(1)
    expect(mcnemarExactTwoSidedP(1, 1)).toBe(1)
    expect(mcnemarExactTwoSidedP(0, 3)).toBeCloseTo(0.25, 10)
  })

  it('judgeAllPositiveGuard：pass 门槛', () => {
    expect(
      judgeAllPositiveGuard({
        n: 10,
        hitAt1Off: 0.5,
        hitAt1On: 0.5,
        hitAt5Off: 0.7,
        hitAt5On: 0.7,
        deltaHitAt1: 0,
        deltaHitAt5: 0,
        regressionRate: 0.05,
        wrongTop1Off: 0.2,
        wrongTop1On: 0.2,
        discordant: { offOnly: 0, onOnly: 0 },
        mcnemarExactP: 1
      }).pass
    ).toBe(true)
    expect(
      judgeAllPositiveGuard({
        n: 10,
        hitAt1Off: 0.5,
        hitAt1On: 0.4,
        hitAt5Off: 0.7,
        hitAt5On: 0.6,
        deltaHitAt1: -0.1,
        deltaHitAt5: -0.1,
        regressionRate: 0.02,
        wrongTop1Off: 0.2,
        wrongTop1On: 0.3,
        discordant: { offOnly: 1, onOnly: 0 },
        mcnemarExactP: 1
      }).pass
    ).toBe(false)
  })

  it('judgeDreamingReuseVerdict：三档边界', () => {
    expect(
      judgeDreamingReuseVerdict({
        n: 10,
        hitAt1Off: 0.4,
        hitAt1On: 0.55,
        hitAt5Off: 0.7,
        hitAt5On: 0.8,
        deltaHitAt1: 0.15,
        deltaHitAt5: 0.1,
        regressionRate: 0.04,
        wrongTop1Off: 0.3,
        wrongTop1On: 0.2,
        discordant: { offOnly: 0, onOnly: 2 },
        mcnemarExactP: 0.5
      })
    ).toBe('positive')

    expect(
      judgeDreamingReuseVerdict({
        n: 10,
        hitAt1Off: 0.5,
        hitAt1On: 0.4,
        hitAt5Off: 0.7,
        hitAt5On: 0.6,
        deltaHitAt1: -0.1,
        deltaHitAt5: -0.1,
        regressionRate: 0.02,
        wrongTop1Off: 0.2,
        wrongTop1On: 0.3,
        discordant: { offOnly: 1, onOnly: 0 },
        mcnemarExactP: 1
      })
    ).toBe('negative')

    expect(
      judgeDreamingReuseVerdict({
        n: 10,
        hitAt1Off: 0.5,
        hitAt1On: 0.55,
        hitAt5Off: 0.7,
        hitAt5On: 0.75,
        deltaHitAt1: 0.05,
        deltaHitAt5: 0.05,
        regressionRate: 0.08,
        wrongTop1Off: 0.2,
        wrongTop1On: 0.2,
        discordant: { offOnly: 1, onOnly: 2 },
        mcnemarExactP: 1
      })
    ).toBe('not_significant')
  })
})

describe('dreaming-reuse-eval · 过期伤害', () => {
  it('过期命题不得进入 NoteMatchSet，且 ON-expired 排序与 OFF 一致 → harm=0', async () => {
    const item = makeExcerpt()
    const note = makeNote({
      text: 'Wasm bundle size drops sharply with link-time optimization.',
      sourceQuote: 'Wasm bundle size drops sharply with link-time optimization.'
    })
    const task: Stage2Task = {
      id: 'test:expired',
      tier: 'concrete',
      clue: 'wasm bundle size link-time optimization',
      targetId: SOURCE_ID,
      clusterId: 'wasm',
      embeddingAnchor: 'wasm::bundle',
      note: 'expired harm probe'
    }

    const harm = await measureExpiredHarm({
      task,
      corpus: [item],
      notes: [note],
      nowMs: NOW_MS,
      offRankedIds: [SOURCE_ID],
      ownerId: OWNER_ID
    })
    expect(harm).toBe(0)

    // 直接断言 buildNoteMatchSet 也挡掉过期行
    const expiredAt = new Date(Date.parse(UPDATED_AT) - 1000).toISOString()
    const expiredNote = { ...note, sourceUpdatedAt: expiredAt }
    const candidates = await findNoteMatchesForQuery({
      ownerId: OWNER_ID,
      contentTerms: ['wasm', 'bundle', 'size'],
      scan: async () => [expiredNote]
    })
    expect(candidates.length).toBeGreaterThan(0)
    const set = buildNoteMatchSet(candidates, new Map([[SOURCE_ID, item]]), [
      'wasm',
      'bundle',
      'size'
    ])
    expect(set.size).toBe(0)
  })
})

describe('dreaming-reuse-eval · 错误命题位移', () => {
  it('ON wrongTop1 且 top1 来自 noteMatches、OFF 不同 top1 → harm=1', () => {
    const wrongId = '22222222-2222-4222-8222-222222222202'
    const noteMatches = new Map([
      [
        wrongId,
        {
          noteId: 'n1',
          sourceMemoryItemId: wrongId,
          matchedTerms: ['wasm'],
          soleCorroboration: true,
          propositionText: 'wrong prop',
          topicAnchor: ['wasm'],
          propositionIndex: 0,
          matchKind: 'literal' as const
        }
      ]
    ])
    expect(
      measureWrongPropositionHarm({
        targetId: SOURCE_ID,
        offRankedIds: [SOURCE_ID],
        onRankedIds: [wrongId, SOURCE_ID],
        noteMatches
      })
    ).toBe(1)
  })

  it('OFF 已是同一 wrongTop1 → 不计位移', () => {
    const wrongId = '22222222-2222-4222-8222-222222222202'
    const noteMatches = new Map([
      [
        wrongId,
        {
          noteId: 'n1',
          sourceMemoryItemId: wrongId,
          matchedTerms: ['wasm'],
          soleCorroboration: true,
          propositionText: 'wrong prop',
          topicAnchor: ['wasm'],
          propositionIndex: 0,
          matchKind: 'literal' as const
        }
      ]
    ])
    expect(
      measureWrongPropositionHarm({
        targetId: SOURCE_ID,
        offRankedIds: [wrongId],
        onRankedIds: [wrongId],
        noteMatches
      })
    ).toBe(0)
  })

  it('非 eligible 回归计入 allPositiveCorrectDisplacement', () => {
    const wrongId = '22222222-2222-4222-8222-222222222203'
    expect(
      measureAllPositiveCorrectDisplacement({
        targetId: SOURCE_ID,
        offHitAt1: true,
        onHitAt1: false,
        onRankedIds: [wrongId],
        noteMatchSourceIds: [wrongId]
      })
    ).toBe(1)
    // 非回归（仍 hit）不计
    expect(
      measureAllPositiveCorrectDisplacement({
        targetId: SOURCE_ID,
        offHitAt1: true,
        onHitAt1: true,
        onRankedIds: [SOURCE_ID],
        noteMatchSourceIds: [wrongId]
      })
    ).toBe(0)
  })

  it('wrong-to-wrong 计入 allPositiveWrongChurn 而不计 displacement', () => {
    const offWrong = '22222222-2222-4222-8222-222222222204'
    const onWrong = '33333333-3333-4333-8333-333333333305'
    expect(
      measureAllPositiveWrongChurn({
        targetId: SOURCE_ID,
        offHitAt1: false,
        wrongTop1On: true,
        offRankedIds: [offWrong],
        onRankedIds: [onWrong],
        noteMatchSourceIds: [onWrong]
      })
    ).toBe(1)
    expect(
      measureAllPositiveCorrectDisplacement({
        targetId: SOURCE_ID,
        offHitAt1: false,
        onHitAt1: false,
        onRankedIds: [onWrong],
        noteMatchSourceIds: [onWrong]
      })
    ).toBe(0)
  })

  it('负例命题误命中计入 negativePropositionFalseHit', () => {
    const onWrong = '22222222-2222-4222-8222-222222222206'
    expect(
      measureNegativePropositionFalseHit({
        targetId: null,
        offRankedIds: [],
        onRankedIds: [onWrong],
        noteMatchSourceIds: [onWrong]
      })
    ).toBe(1)
    // OFF/ON 同一 top1 → 不计
    expect(
      measureNegativePropositionFalseHit({
        targetId: null,
        offRankedIds: [onWrong],
        onRankedIds: [onWrong],
        noteMatchSourceIds: [onWrong]
      })
    ).toBe(0)
  })
})

describe('dreaming-reuse-eval · 命题门变体过滤', () => {
  const singleTermSole: NoteProvenance = {
    noteId: 'n-single',
    sourceMemoryItemId: 'src-single',
    matchedTerms: ['wasm'],
    soleCorroboration: true,
    propositionText: 'single term sole',
    topicAnchor: ['wasm'],
    propositionIndex: 0,
    matchKind: 'literal'
  }
  const multiTermSole: NoteProvenance = {
    noteId: 'n-multi-sole',
    sourceMemoryItemId: 'src-multi-sole',
    matchedTerms: ['wasm', 'bundle'],
    soleCorroboration: true,
    propositionText: 'multi sole',
    topicAnchor: ['wasm'],
    propositionIndex: 0,
    matchKind: 'literal'
  }
  const fullCoverNoSole: NoteProvenance = {
    noteId: 'n-full',
    sourceMemoryItemId: 'src-full',
    matchedTerms: ['Wasm', 'Bundle', 'Size'],
    soleCorroboration: false,
    propositionText: 'full cover',
    topicAnchor: ['wasm'],
    propositionIndex: 0,
    matchKind: 'literal'
  }
  const partialNoSole: NoteProvenance = {
    noteId: 'n-partial',
    sourceMemoryItemId: 'src-partial',
    matchedTerms: ['wasm'],
    soleCorroboration: false,
    propositionText: 'partial',
    topicAnchor: ['wasm'],
    propositionIndex: 0,
    matchKind: 'literal'
  }

  const noteMatches = new Map<string, NoteProvenance>([
    [singleTermSole.sourceMemoryItemId, singleTermSole],
    [multiTermSole.sourceMemoryItemId, multiTermSole],
    [fullCoverNoSole.sourceMemoryItemId, fullCoverNoSole],
    [partialNoSole.sourceMemoryItemId, partialNoSole]
  ])
  const contentTerms = ['wasm', 'bundle', 'size']

  it('v0_current：过滤结果与原集相同（同引用）', () => {
    const filtered = filterNoteMatchSetByVariant(noteMatches, 'v0_current', contentTerms)
    expect(filtered).toBe(noteMatches)
    expect(filtered.size).toBe(4)
  })

  it('v1_min2：滤掉单 term provenance', () => {
    const filtered = filterNoteMatchSetByVariant(noteMatches, 'v1_min2', contentTerms)
    expect([...filtered.keys()].sort()).toEqual(
      [multiTermSole.sourceMemoryItemId, fullCoverNoSole.sourceMemoryItemId].sort()
    )
  })

  it('v2_full_coverage：只留全覆盖；contentTerms 空时保留全部', () => {
    const filtered = filterNoteMatchSetByVariant(noteMatches, 'v2_full_coverage', contentTerms)
    expect([...filtered.keys()]).toEqual([fullCoverNoSole.sourceMemoryItemId])
    const keepAll = filterNoteMatchSetByVariant(noteMatches, 'v2_full_coverage', [])
    expect(keepAll.size).toBe(4)
  })

  it('v3_no_sole：滤掉 soleCorroboration', () => {
    const filtered = filterNoteMatchSetByVariant(noteMatches, 'v3_no_sole', contentTerms)
    expect([...filtered.keys()].sort()).toEqual(
      [fullCoverNoSole.sourceMemoryItemId, partialNoSole.sourceMemoryItemId].sort()
    )
  })

  it('v4_min2_no_sole：为 v1 ∩ v3', () => {
    const filtered = filterNoteMatchSetByVariant(noteMatches, 'v4_min2_no_sole', contentTerms)
    expect([...filtered.keys()]).toEqual([fullCoverNoSole.sourceMemoryItemId])
  })
})

describe('dreaming-reuse-eval · 语义候选入集', () => {
  it('注入 loadEmbeddings 时语义候选能进入同一 NoteMatchSet', async () => {
    const item = makeExcerpt()
    // 字面零重叠：命题与 contentTerms 词面互不包含（避免 wasm⊂webassembly）
    const note = makeNote({
      text: 'Binary artifact footprint shrinks under link-time passes.',
      sourceQuote: 'Wasm bundle size drops sharply with link-time optimization.',
      topicAnchor: ['binary', 'artifact', 'footprint']
    })
    const contentTerms = ['quokka', 'rottnest', 'island']
    const queryVector = makeFakeEmbedding('semantic-rescue-query', HYBRID_FAKE_EMBEDDING_DIM)
    const noteVector = makeFakeEmbedding('semantic-rescue-query', HYBRID_FAKE_EMBEDDING_DIM)

    const literalOnly = await findNoteMatchesForQuery({
      ownerId: OWNER_ID,
      contentTerms,
      scan: async () => [note],
      semanticEnabled: false
    })
    expect(literalOnly).toEqual([])

    const withSemantic = await findNoteMatchesForQuery({
      ownerId: OWNER_ID,
      contentTerms,
      scan: async () => [note],
      queryVector,
      semanticEnabled: true,
      semanticMinSimilarity: 0.5,
      loadEmbeddings: async () => new Map([[note.id, noteVector]])
    })
    expect(withSemantic).toHaveLength(1)
    expect(withSemantic[0]!.matchKind).toBe('semantic')

    const set = buildNoteMatchSet(withSemantic, new Map([[SOURCE_ID, item]]), contentTerms)
    expect(set.has(SOURCE_ID)).toBe(true)
    expect(set.get(SOURCE_ID)?.matchKind).toBe('semantic')

    const task: Stage2Task = {
      id: 'test:semantic',
      tier: 'vague',
      clue: 'quokka rottnest island',
      targetId: SOURCE_ID,
      clusterId: 'wildlife',
      embeddingAnchor: 'wildlife::shared',
      note: 'semantic inject'
    }
    const viaBuilder = await buildLiteralNoteMatchSetForTask({
      task,
      notes: [note],
      corpus: [item],
      nowMs: NOW_MS,
      ownerId: OWNER_ID,
      semanticInjection: {
        queryVector,
        semanticMinSimilarity: 0.5,
        loadEmbeddings: async () => new Map([[note.id, noteVector]])
      }
    })
    expect(viaBuilder.has(SOURCE_ID)).toBe(true)
  })
})
