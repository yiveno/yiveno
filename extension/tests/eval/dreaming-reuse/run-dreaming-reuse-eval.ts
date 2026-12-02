/**
 * Dreaming 命题复用评测：离线配对 harness。
 * 用 user-sim 冻结命题与留出探针比较 OFF / ON-字面；不翻生产开关、不改产品 Recall。
 * 语义臂仅预留注入点；首轮脚本不提供真实命题向量。
 */

import { parseRecallClue } from '@/core/recall/parse-recall-clue'
import { retrievalContentTerms } from '@/core/recall/content-term-corroboration'
import {
  buildNoteMatchSet,
  findNoteMatchesForQuery,
  type NoteMatchSet
} from '@/core/recall/note-match'
import { DREAMING_SCHEMA_VERSION } from '@/core/dreaming/dreaming-constants'
import type { MemoryItem } from '@/core/memory/memory-item'
import {
  buildMemoryNoteId,
  type MemoryNoteRecord
} from '@/infrastructure/indexeddb/memory-notes-types'

import { runStage2Case } from '../clue-chain/stage2/run-case'
import type { Stage2Task } from '../clue-chain/stage2/types'
import {
  generateUserSimDataset,
  type UserSimClueType,
  type UserSimQuery
} from '../user-sim/generate'
import { validateUserSimDataset } from '../user-sim/validate'
import { toStage2Tasks } from '../user-sim/to-stage2'

export const DREAMING_REUSE_SEED = 42 as const
export const DREAMING_REUSE_END_ISO = '2026-11-28' as const
export const DREAMING_REUSE_NOW_MS = Date.parse(`${DREAMING_REUSE_END_ISO}T12:00:00Z`)
export const DREAMING_REUSE_DREAM_RUN_ID = 'user-sim-dreaming-frozen' as const

/** 冻结 Dreaming 报告中的单条命题。 */
export type FrozenDreamingProposition = {
  text: string
  sourceQuote: string
  topicAnchor?: string[]
}

/** 冻结 Dreaming 报告中的单行（按源条目）。 */
export type FrozenDreamingRow = {
  sourceId: string
  status?: string
  propositions: FrozenDreamingProposition[]
}

/** 冻结报告单 persona 块。 */
export type FrozenDreamingPersonaBlock = {
  summary: {
    sources: number
    totalPropositions: number
    verbatimRate: number
    anchorCoverage: number
    emptyRate: number
    parseFailures?: number
    statusCounts?: Record<string, number>
  }
  rows: FrozenDreamingRow[]
}

/** 冻结 Dreaming 报告（runs-dreaming/latest.json）。 */
export type FrozenDreamingReport = {
  schemaVersion: number
  generatedAt?: string
  baseCommit?: string
  track?: unknown
  personas: Record<string, FrozenDreamingPersonaBlock>
}

export type DreamingReuseVerdict = 'positive' | 'negative' | 'not_significant'

export type DreamingReuseCaseRow = {
  persona: string
  taskId: string
  queryId: string
  clueType: UserSimClueType
  targetId: string | null
  eligible: boolean
  offRankedIds: string[]
  onRankedIds: string[]
  offHitAt1: boolean
  onHitAt1: boolean
  offHitAt5: boolean
  onHitAt5: boolean
  wrongTop1Off: boolean
  wrongTop1On: boolean
  noteMatchSourceIds: string[]
}

export type DreamingReusePairMetrics = {
  n: number
  hitAt1Off: number
  hitAt1On: number
  hitAt5Off: number
  hitAt5On: number
  deltaHitAt1: number
  deltaHitAt5: number
  regressionRate: number
  wrongTop1Off: number
  wrongTop1On: number
  discordant: { offOnly: number; onOnly: number }
  /** 双侧 McNemar 精确 p（discordant offOnly/onOnly；总数 0 → 1）。 */
  mcnemarExactP: number
}

export type DreamingReuseHarmBuckets = {
  expiredHarm: number
  /** eligible 正例：ON wrongTop1 且 top1 来自 noteMatches、OFF 非同一 top1。 */
  wrongPropositionHarm: number
  /**
   * 全正例正确位移回归：targetId 非空、OFF hitAt1、ON 非 hitAt1、ON top1 ∈ noteMatches。
   * 含非 eligible，补 Batch 1 漏计。
   */
  allPositiveCorrectDisplacement: number
  /**
   * 全正例 wrong→wrong 命题搅动：targetId 非空、OFF 非 hitAt1、ON wrongTop1、
   * ON top1 ∈ noteMatches、且 OFF top1 ≠ ON top1。
   */
  allPositiveWrongChurn: number
  /**
   * 负例命题误命中：targetId 空、ON 邻域非空、ON top1 ∈ noteMatches、OFF top1 ≠ ON top1。
   */
  negativePropositionFalseHit: number
  /** 本批固定 0；死链交互归 O-04，不在本批构造 linkStatus。 */
  staleInteraction: number
  staleInteractionNote: string
}

/** allPositive 护栏（不改 eligible verdict）。 */
export type DreamingReuseAllPositiveGuard = {
  deltaHitAt1: number
  regressionRate: number
  /** deltaHitAt1 >= 0 且 regressionRate <= 0.05 */
  pass: boolean
}

export type DreamingReuseWriteQuality = {
  frozenSummary: FrozenDreamingPersonaBlock['summary']
  /** 用源 selectedText 重算的逐字率 */
  verbatimRateRecalc: number
  anchorCoverage: number
  emptyRate: number
  totalPropositions: number
  skippedMissingSources: number
  skippedMissingSourceIds: string[]
}

export type DreamingReusePersonaReport = {
  persona: string
  writeQuality: DreamingReuseWriteQuality
  compiledSourceIds: string[]
  eligiblePositive: DreamingReusePairMetrics
  allPositive: DreamingReusePairMetrics
  negative: {
    n: number
    falseHitOff: number
    falseHitOn: number
    negativeFalseHitRateOff: number
    negativeFalseHitRateOn: number
  }
  byClueType: Partial<Record<UserSimClueType, DreamingReusePairMetrics>>
  harm: DreamingReuseHarmBuckets
  verdict: DreamingReuseVerdict
}

export type DreamingReuseAggregate = {
  eligiblePositive: DreamingReusePairMetrics
  allPositive: DreamingReusePairMetrics
  /** allPositive 护栏；verdict 仍只由 eligiblePositive 决定。 */
  allPositiveGuard: DreamingReuseAllPositiveGuard
  negative: {
    n: number
    falseHitOff: number
    falseHitOn: number
    negativeFalseHitRateOff: number
    negativeFalseHitRateOn: number
  }
  harm: DreamingReuseHarmBuckets
  verdict: DreamingReuseVerdict
  byPersona: Record<string, DreamingReuseVerdict>
  byClueType: Partial<Record<UserSimClueType, DreamingReusePairMetrics>>
}

export type DreamingReuseSemanticArm = {
  status: 'not_interpretable_fake_embedding' | 'provided'
  metrics: DreamingReusePairMetrics | null
  note: string
}

export type DreamingReuseReport = {
  schemaVersion: 1
  kind: 'dreaming-reuse'
  head: string
  startedAt: string
  finishedAt: string
  seed: number
  endIso: string
  frozenDreamingRun: {
    pathHint: string
    baseCommit: string | null
    generatedAt: string | null
  }
  semanticArm: DreamingReuseSemanticArm
  personas: Record<string, DreamingReusePersonaReport>
  aggregate: DreamingReuseAggregate
  cases: DreamingReuseCaseRow[]
}

/** 语义向量注入点（首轮脚本不传；单测可注入）。 */
export type DreamingReuseSemanticInjection = {
  queryVector: ArrayLike<number>
  loadEmbeddings: (noteIds: readonly string[]) => Promise<ReadonlyMap<string, ArrayLike<number>>>
  semanticMinSimilarity: number
}

export type RunDreamingReuseEvalInput = {
  frozenReport: FrozenDreamingReport
  head: string
  seed?: number
  endIso?: string
  nowMs?: number
  frozenPathHint?: string
  /** 预留：真实命题向量；不传则 semanticArm 标 not_interpretable_fake_embedding。 */
  semanticInjection?: DreamingReuseSemanticInjection
}

function shiftIsoBackOneSecond(iso: string): string {
  return new Date(Date.parse(iso) - 1000).toISOString()
}

function hitAt1(rankedIds: readonly string[], targetId: string | null): boolean {
  if (targetId == null || rankedIds.length === 0) return false
  return rankedIds[0] === targetId
}

function hitAt5(rankedIds: readonly string[], targetId: string | null): boolean {
  if (targetId == null) return false
  return rankedIds.slice(0, 5).includes(targetId)
}

function wrongTop1(rankedIds: readonly string[], targetId: string | null): boolean {
  if (targetId == null || rankedIds.length === 0) return false
  return rankedIds[0] !== targetId
}

/** 公开：供单测断言 hit / 回归 / 位移。 */
export function computePairMetrics(
  rows: readonly {
    offHitAt1: boolean
    onHitAt1: boolean
    offHitAt5: boolean
    onHitAt5: boolean
    wrongTop1Off: boolean
    wrongTop1On: boolean
  }[]
): DreamingReusePairMetrics {
  const n = rows.length
  let hitAt1Off = 0
  let hitAt1On = 0
  let hitAt5Off = 0
  let hitAt5On = 0
  let wrongTop1Off = 0
  let wrongTop1On = 0
  let offOnly = 0
  let onOnly = 0
  let regressions = 0
  for (const row of rows) {
    if (row.offHitAt1) hitAt1Off++
    if (row.onHitAt1) hitAt1On++
    if (row.offHitAt5) hitAt5Off++
    if (row.onHitAt5) hitAt5On++
    if (row.wrongTop1Off) wrongTop1Off++
    if (row.wrongTop1On) wrongTop1On++
    if (row.offHitAt1 && !row.onHitAt1) {
      offOnly++
      regressions++
    }
    if (row.onHitAt1 && !row.offHitAt1) onOnly++
  }
  return {
    n,
    hitAt1Off: n > 0 ? hitAt1Off / n : 0,
    hitAt1On: n > 0 ? hitAt1On / n : 0,
    hitAt5Off: n > 0 ? hitAt5Off / n : 0,
    hitAt5On: n > 0 ? hitAt5On / n : 0,
    deltaHitAt1: n > 0 ? hitAt1On / n - hitAt1Off / n : 0,
    deltaHitAt5: n > 0 ? hitAt5On / n - hitAt5Off / n : 0,
    regressionRate: hitAt1Off > 0 ? regressions / hitAt1Off : 0,
    wrongTop1Off: n > 0 ? wrongTop1Off / n : 0,
    wrongTop1On: n > 0 ? wrongTop1On / n : 0,
    discordant: { offOnly, onOnly },
    mcnemarExactP: mcnemarExactTwoSidedP(offOnly, onOnly)
  }
}

/** C(n, k)；k 取对称较小侧，避免大阶乘。 */
function binomialCoeff(n: number, k: number): number {
  if (k < 0 || k > n) return 0
  const kk = Math.min(k, n - k)
  let r = 1
  for (let i = 1; i <= kk; i++) {
    r = (r * (n - kk + i)) / i
  }
  return r
}

/**
 * McNemar 双侧精确 p：对 discordant (offOnly, onOnly) 做 Binomial(n, 0.5) 精确检验。
 * n = offOnly + onOnly；n === 0 → 1。
 */
export function mcnemarExactTwoSidedP(offOnly: number, onOnly: number): number {
  const n = offOnly + onOnly
  if (n === 0) return 1
  const observed = Math.min(offOnly, onOnly)
  let sum = 0
  for (let i = 0; i <= observed; i++) {
    sum += binomialCoeff(n, i)
  }
  return Math.min(1, (2 * sum) / 2 ** n)
}

/** allPositive 护栏：不抬升 / 不压低 eligible verdict。 */
export function judgeAllPositiveGuard(
  metrics: DreamingReusePairMetrics
): DreamingReuseAllPositiveGuard {
  return {
    deltaHitAt1: metrics.deltaHitAt1,
    regressionRate: metrics.regressionRate,
    pass: metrics.deltaHitAt1 >= 0 && metrics.regressionRate <= 0.05
  }
}

/** 判定只基于 eligiblePositive 主分析集。 */
export function judgeDreamingReuseVerdict(metrics: DreamingReusePairMetrics): DreamingReuseVerdict {
  if (metrics.deltaHitAt1 >= 0.1 && metrics.regressionRate <= 0.05) return 'positive'
  if (metrics.deltaHitAt1 <= 0 || metrics.regressionRate > 0.1) return 'negative'
  return 'not_significant'
}

/**
 * 把冻结命题行转为 MemoryNoteRecord。
 * sourceId 必须已在 itemsById 中（调用方先过滤缺失）。
 */
export function frozenRowsToNotes(
  rows: readonly FrozenDreamingRow[],
  itemsById: ReadonlyMap<string, MemoryItem>
): { notes: MemoryNoteRecord[]; skippedMissingSources: string[] } {
  const notes: MemoryNoteRecord[] = []
  const skippedMissingSources: string[] = []
  for (const row of rows) {
    const item = itemsById.get(row.sourceId)
    if (!item) {
      skippedMissingSources.push(row.sourceId)
      continue
    }
    row.propositions.forEach((prop, index) => {
      notes.push({
        id: buildMemoryNoteId(item.ownerId, row.sourceId, index),
        ownerId: item.ownerId,
        sourceMemoryItemId: row.sourceId,
        sourceType: item.type,
        text: prop.text,
        sourceQuote: prop.sourceQuote,
        topicAnchor: prop.topicAnchor ? [...prop.topicAnchor] : [],
        dreamRunId: DREAMING_REUSE_DREAM_RUN_ID,
        version: 1,
        schemaVersion: DREAMING_SCHEMA_VERSION,
        sourceUpdatedAt: item.updatedAt,
        createdAt: item.updatedAt,
        updatedAt: item.updatedAt
      })
    })
  }
  return { notes, skippedMissingSources }
}

/** 用源 selectedText 重算逐字率（仅 text_excerpt；书签无 selectedText 计 0 命中）。 */
export function recalcVerbatimRate(
  rows: readonly FrozenDreamingRow[],
  itemsById: ReadonlyMap<string, MemoryItem>
): { verbatimRate: number; totalPropositions: number } {
  let total = 0
  let verbatim = 0
  for (const row of rows) {
    const item = itemsById.get(row.sourceId)
    const selectedText =
      item && item.type === 'text_excerpt' ? (item.payload.selectedText ?? '') : ''
    for (const prop of row.propositions) {
      total++
      if (selectedText.length > 0 && selectedText.includes(prop.sourceQuote)) verbatim++
    }
  }
  return {
    totalPropositions: total,
    verbatimRate: total > 0 ? verbatim / total : 0
  }
}

/**
 * 过期伤害：把命题 sourceUpdatedAt 改成源 updatedAt 之前 1 秒，
 * 若仍进入 NoteMatchSet，或 ON-expired 排序与 OFF 不同，计 1。
 */
export async function measureExpiredHarm(input: {
  task: Stage2Task
  corpus: readonly MemoryItem[]
  notes: readonly MemoryNoteRecord[]
  nowMs: number
  offRankedIds: readonly string[]
  ownerId: string
}): Promise<number> {
  const itemsById = new Map(input.corpus.map(item => [item.id, item]))
  const expiredNotes: MemoryNoteRecord[] = input.notes.map(note => {
    const item = itemsById.get(note.sourceMemoryItemId)
    const base = item?.updatedAt ?? note.sourceUpdatedAt
    const expiredAt = shiftIsoBackOneSecond(base)
    return { ...note, sourceUpdatedAt: expiredAt, updatedAt: expiredAt, createdAt: expiredAt }
  })

  const parsed = parseRecallClue(input.task.clue.trim(), { nowMs: input.nowMs })
  const contentTerms = retrievalContentTerms(parsed)
  const candidates = await findNoteMatchesForQuery({
    ownerId: input.ownerId,
    contentTerms,
    scan: async () => [...expiredNotes]
  })
  const noteMatches = buildNoteMatchSet(candidates, itemsById, contentTerms)
  // 过期后仍入集 → 伤害；空集与 OFF（不传 noteMatches）等价，不再跑融合以免空 Map 与 undefined 分叉
  if (noteMatches.size === 0) return 0

  const onExpired = await runStage2Case({
    task: input.task,
    corpus: input.corpus,
    nowMs: input.nowMs,
    noteMatches
  })
  const same =
    onExpired.rankedIds.length === input.offRankedIds.length &&
    onExpired.rankedIds.every((id, i) => id === input.offRankedIds[i])
  return same ? 0 : 1
}

/**
 * eligible 错误命题位移：ON wrongTop1 且 ON top1 在 noteMatches 中，且 OFF 不是同一 wrongTop1。
 */
export function measureWrongPropositionHarm(input: {
  targetId: string
  offRankedIds: readonly string[]
  onRankedIds: readonly string[]
  noteMatches: NoteMatchSet
}): number {
  const onTop = input.onRankedIds[0]
  if (!onTop || onTop === input.targetId) return 0
  if (!input.noteMatches.has(onTop)) return 0
  const offTop = input.offRankedIds[0]
  if (offTop === onTop) return 0
  return 1
}

/** 全正例：OFF 正确 Top1 → ON 被命题顶掉（含非 eligible）。 */
export function measureAllPositiveCorrectDisplacement(input: {
  targetId: string | null
  offHitAt1: boolean
  onHitAt1: boolean
  onRankedIds: readonly string[]
  noteMatchSourceIds: readonly string[]
}): number {
  if (input.targetId == null) return 0
  if (!input.offHitAt1 || input.onHitAt1) return 0
  const onTop = input.onRankedIds[0]
  if (!onTop) return 0
  return input.noteMatchSourceIds.includes(onTop) ? 1 : 0
}

/** 全正例：wrong→wrong 且 ON top1 来自命题、与 OFF top1 不同。 */
export function measureAllPositiveWrongChurn(input: {
  targetId: string | null
  offHitAt1: boolean
  wrongTop1On: boolean
  offRankedIds: readonly string[]
  onRankedIds: readonly string[]
  noteMatchSourceIds: readonly string[]
}): number {
  if (input.targetId == null) return 0
  if (input.offHitAt1) return 0
  if (!input.wrongTop1On) return 0
  const onTop = input.onRankedIds[0]
  if (!onTop) return 0
  if (!input.noteMatchSourceIds.includes(onTop)) return 0
  const offTop = input.offRankedIds[0]
  if (offTop === onTop) return 0
  return 1
}

/** 负例：ON 非空且 top1 来自命题、与 OFF top1 不同。 */
export function measureNegativePropositionFalseHit(input: {
  targetId: string | null
  offRankedIds: readonly string[]
  onRankedIds: readonly string[]
  noteMatchSourceIds: readonly string[]
}): number {
  if (input.targetId != null) return 0
  if (input.onRankedIds.length === 0) return 0
  const onTop = input.onRankedIds[0]
  if (!onTop) return 0
  if (!input.noteMatchSourceIds.includes(onTop)) return 0
  const offTop = input.offRankedIds[0]
  if (offTop === onTop) return 0
  return 1
}

/** 为单条 task 构建 ON-字面 NoteMatchSet（可注入语义向量）。 */
export async function buildLiteralNoteMatchSetForTask(input: {
  task: Stage2Task
  notes: readonly MemoryNoteRecord[]
  corpus: readonly MemoryItem[]
  nowMs: number
  ownerId: string
  semanticInjection?: DreamingReuseSemanticInjection
}): Promise<NoteMatchSet> {
  const parsed = parseRecallClue(input.task.clue.trim(), { nowMs: input.nowMs })
  const contentTerms = retrievalContentTerms(parsed)
  const itemsById = new Map(input.corpus.map(item => [item.id, item]))
  const candidates = await findNoteMatchesForQuery({
    ownerId: input.ownerId,
    contentTerms,
    scan: async () => [...input.notes],
    ...(input.semanticInjection
      ? {
          queryVector: input.semanticInjection.queryVector,
          semanticEnabled: true,
          semanticMinSimilarity: input.semanticInjection.semanticMinSimilarity,
          loadEmbeddings: input.semanticInjection.loadEmbeddings
        }
      : {})
  })
  return buildNoteMatchSet(candidates, itemsById, contentTerms)
}

function mergeHarm(parts: DreamingReuseHarmBuckets[]): DreamingReuseHarmBuckets {
  return {
    expiredHarm: parts.reduce((s, p) => s + p.expiredHarm, 0),
    wrongPropositionHarm: parts.reduce((s, p) => s + p.wrongPropositionHarm, 0),
    allPositiveCorrectDisplacement: parts.reduce((s, p) => s + p.allPositiveCorrectDisplacement, 0),
    allPositiveWrongChurn: parts.reduce((s, p) => s + p.allPositiveWrongChurn, 0),
    negativePropositionFalseHit: parts.reduce((s, p) => s + p.negativePropositionFalseHit, 0),
    staleInteraction: 0,
    staleInteractionNote: '死链交互归 O-04；本批不构造 linkStatus，固定报 0'
  }
}

/** 跑完整评测。 */
export async function runDreamingReuseEval(
  input: RunDreamingReuseEvalInput
): Promise<DreamingReuseReport> {
  const seed = input.seed ?? DREAMING_REUSE_SEED
  const endIso = input.endIso ?? DREAMING_REUSE_END_ISO
  const nowMs = input.nowMs ?? DREAMING_REUSE_NOW_MS
  const startedAt = new Date()
  const personaIds = Object.keys(input.frozenReport.personas)
  const allCases: DreamingReuseCaseRow[] = []
  const personas: Record<string, DreamingReusePersonaReport> = {}

  for (const personaId of personaIds) {
    const frozen = input.frozenReport.personas[personaId]!
    const data = generateUserSimDataset({ seed, endIso, personaId })
    const problems = validateUserSimDataset(data)
    if (problems.length > 0) {
      throw new Error(`user-sim validate failed for ${personaId}: ${problems.join('; ')}`)
    }

    const itemsById = new Map(data.memoryItems.map(item => [item.id, item]))
    const { notes, skippedMissingSources } = frozenRowsToNotes(frozen.rows, itemsById)
    const verbatim = recalcVerbatimRate(frozen.rows, itemsById)
    const compiledSourceIds = [
      ...new Set(
        frozen.rows
          .filter(row => row.propositions.length > 0 && itemsById.has(row.sourceId))
          .map(row => row.sourceId)
      )
    ]
    const compiledSet = new Set(compiledSourceIds)

    const tasks = toStage2Tasks(data)
    const queryByTaskId = new Map<string, UserSimQuery>()
    for (const q of data.groundTruth.queries) {
      queryByTaskId.set(`${data.meta.persona}:${q.id}`, q)
    }

    const ownerId = data.memoryItems[0]?.ownerId
    if (!ownerId) {
      throw new Error(`user-sim dataset empty for ${personaId}`)
    }

    let expiredHarm = 0
    let wrongPropositionHarm = 0
    let allPositiveCorrectDisplacement = 0
    let allPositiveWrongChurn = 0
    let negativePropositionFalseHit = 0
    const personaCases: DreamingReuseCaseRow[] = []

    for (const task of tasks) {
      const query = queryByTaskId.get(task.id)
      if (!query) {
        throw new Error(`missing groundTruth query for task ${task.id}`)
      }

      const noteMatches = await buildLiteralNoteMatchSetForTask({
        task,
        notes,
        corpus: data.memoryItems,
        nowMs,
        ownerId
        // 首轮字面臂：不注入 semanticInjection（即便外层有也只进 semanticArm 报告）
      })

      const off = await runStage2Case({
        task,
        corpus: data.memoryItems,
        nowMs
      })
      const on = await runStage2Case({
        task,
        corpus: data.memoryItems,
        nowMs,
        noteMatches
      })

      const eligible = task.targetId != null && compiledSet.has(task.targetId)
      const noteMatchSourceIds = [...noteMatches.keys()]
      const offHitAt1 = hitAt1(off.rankedIds, task.targetId)
      const onHitAt1 = hitAt1(on.rankedIds, task.targetId)
      const wrongTop1On = wrongTop1(on.rankedIds, task.targetId)

      const row: DreamingReuseCaseRow = {
        persona: personaId,
        taskId: task.id,
        queryId: query.id,
        clueType: query.type,
        targetId: task.targetId,
        eligible,
        offRankedIds: off.rankedIds,
        onRankedIds: on.rankedIds,
        offHitAt1,
        onHitAt1,
        offHitAt5: hitAt5(off.rankedIds, task.targetId),
        onHitAt5: hitAt5(on.rankedIds, task.targetId),
        wrongTop1Off: wrongTop1(off.rankedIds, task.targetId),
        wrongTop1On,
        noteMatchSourceIds
      }
      personaCases.push(row)

      allPositiveCorrectDisplacement += measureAllPositiveCorrectDisplacement({
        targetId: task.targetId,
        offHitAt1,
        onHitAt1,
        onRankedIds: on.rankedIds,
        noteMatchSourceIds
      })
      allPositiveWrongChurn += measureAllPositiveWrongChurn({
        targetId: task.targetId,
        offHitAt1,
        wrongTop1On,
        offRankedIds: off.rankedIds,
        onRankedIds: on.rankedIds,
        noteMatchSourceIds
      })
      negativePropositionFalseHit += measureNegativePropositionFalseHit({
        targetId: task.targetId,
        offRankedIds: off.rankedIds,
        onRankedIds: on.rankedIds,
        noteMatchSourceIds
      })

      if (eligible) {
        expiredHarm += await measureExpiredHarm({
          task,
          corpus: data.memoryItems,
          notes,
          nowMs,
          offRankedIds: off.rankedIds,
          ownerId
        })
        wrongPropositionHarm += measureWrongPropositionHarm({
          targetId: task.targetId!,
          offRankedIds: off.rankedIds,
          onRankedIds: on.rankedIds,
          noteMatches
        })
      }
    }

    allCases.push(...personaCases)

    const eligibleRows = personaCases.filter(c => c.eligible)
    const allPositiveRows = personaCases.filter(c => c.targetId != null)
    const negativeRows = personaCases.filter(c => c.targetId == null)

    const eligiblePositive = computePairMetrics(eligibleRows)
    const allPositive = computePairMetrics(allPositiveRows)
    const byClueType: Partial<Record<UserSimClueType, DreamingReusePairMetrics>> = {}
    for (const clueType of [
      'concrete',
      'paraphrase',
      'associative',
      'temporal',
      'vague',
      'negative'
    ] as const) {
      const subset = eligibleRows.filter(c => c.clueType === clueType)
      if (subset.length > 0) byClueType[clueType] = computePairMetrics(subset)
    }

    const falseHitOff = negativeRows.filter(c => c.offRankedIds.length > 0).length
    const falseHitOn = negativeRows.filter(c => c.onRankedIds.length > 0).length
    const harm: DreamingReuseHarmBuckets = {
      expiredHarm,
      wrongPropositionHarm,
      allPositiveCorrectDisplacement,
      allPositiveWrongChurn,
      negativePropositionFalseHit,
      staleInteraction: 0,
      staleInteractionNote: '死链交互归 O-04；本批不构造 linkStatus，固定报 0'
    }
    const verdict = judgeDreamingReuseVerdict(eligiblePositive)

    personas[personaId] = {
      persona: personaId,
      writeQuality: {
        frozenSummary: frozen.summary,
        verbatimRateRecalc: verbatim.verbatimRate,
        anchorCoverage: frozen.summary.anchorCoverage,
        emptyRate: frozen.summary.emptyRate,
        totalPropositions: verbatim.totalPropositions,
        skippedMissingSources: skippedMissingSources.length,
        skippedMissingSourceIds: skippedMissingSources
      },
      compiledSourceIds,
      eligiblePositive,
      allPositive,
      negative: {
        n: negativeRows.length,
        falseHitOff,
        falseHitOn,
        negativeFalseHitRateOff: negativeRows.length > 0 ? falseHitOff / negativeRows.length : 0,
        negativeFalseHitRateOn: negativeRows.length > 0 ? falseHitOn / negativeRows.length : 0
      },
      byClueType,
      harm,
      verdict
    }
  }

  const eligibleAll = allCases.filter(c => c.eligible)
  const allPositiveAll = allCases.filter(c => c.targetId != null)
  const negativeAll = allCases.filter(c => c.targetId == null)
  const aggregateEligible = computePairMetrics(eligibleAll)
  const aggregateAllPositive = computePairMetrics(allPositiveAll)
  const aggregateHarm = mergeHarm(Object.values(personas).map(p => p.harm))
  const aggregateVerdict = judgeDreamingReuseVerdict(aggregateEligible)
  const allPositiveGuard = judgeAllPositiveGuard(aggregateAllPositive)

  const byClueTypeAgg: Partial<Record<UserSimClueType, DreamingReusePairMetrics>> = {}
  for (const clueType of ['concrete', 'paraphrase', 'associative', 'temporal', 'vague'] as const) {
    const subset = eligibleAll.filter(c => c.clueType === clueType)
    if (subset.length > 0) byClueTypeAgg[clueType] = computePairMetrics(subset)
  }

  const falseHitOff = negativeAll.filter(c => c.offRankedIds.length > 0).length
  const falseHitOn = negativeAll.filter(c => c.onRankedIds.length > 0).length

  const semanticArm: DreamingReuseSemanticArm = input.semanticInjection
    ? {
        status: 'provided',
        metrics: null,
        note: '语义注入已提供，但本批主判定仍只基于字面臂；语义配对指标未并入 verdict'
      }
    : {
        status: 'not_interpretable_fake_embedding',
        metrics: null,
        note: '首轮不提供真实命题向量；fake embedding 不可解释，语义臂指标置 null'
      }

  return {
    schemaVersion: 1,
    kind: 'dreaming-reuse',
    head: input.head,
    startedAt: startedAt.toISOString(),
    finishedAt: new Date().toISOString(),
    seed,
    endIso,
    frozenDreamingRun: {
      pathHint: input.frozenPathHint ?? 'tests/eval/user-sim/runs-dreaming/latest.json',
      baseCommit:
        typeof input.frozenReport.baseCommit === 'string' ? input.frozenReport.baseCommit : null,
      generatedAt:
        typeof input.frozenReport.generatedAt === 'string' ? input.frozenReport.generatedAt : null
    },
    semanticArm,
    personas,
    aggregate: {
      eligiblePositive: aggregateEligible,
      allPositive: aggregateAllPositive,
      allPositiveGuard,
      negative: {
        n: negativeAll.length,
        falseHitOff,
        falseHitOn,
        negativeFalseHitRateOff: negativeAll.length > 0 ? falseHitOff / negativeAll.length : 0,
        negativeFalseHitRateOn: negativeAll.length > 0 ? falseHitOn / negativeAll.length : 0
      },
      harm: aggregateHarm,
      verdict: aggregateVerdict,
      byPersona: Object.fromEntries(Object.entries(personas).map(([id, p]) => [id, p.verdict])),
      byClueType: byClueTypeAgg
    },
    cases: allCases
  }
}
