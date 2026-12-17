/**
 * SANE synopsis Phase 0：冻结双池并集候选 + FULL 硬验收 + 天花板统计 + S5 FTS-only。
 * 零 LLM / 零网络。用法：bun tests/eval/sane-synopsis/scripts/run-phase0.mjs
 */

import { execSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import type { MemoryItem } from '@/core/memory/memory-item'
import { runStage2Case } from '../../clue-chain/stage2/run-case'
import { rankOfGold } from '../../metrics'
import { USER_SIM_PERSONAS } from '../../user-sim/personas'
import { generateUserSimDataset, type UserSimClueType } from '../../user-sim/generate'
import { validateUserSimDataset } from '../../user-sim/validate'
import { toStage2Tasks } from '../../user-sim/to-stage2'
import { itemDate, itemDomain, itemExcerptText, itemNote, itemTitle } from '../lib/item-fields'
import {
  EXPECTED_CASES,
  NOW_MS,
  SEED,
  END_ISO,
  buildSharedPools,
  computeAdjustedRank,
  detectKeywordLeader,
  dupKeyOf,
  runFtsOnlyRankedIds,
  runFullViaFuseHybrid
} from '../lib/pipeline'

const scriptDir = dirname(fileURLToPath(import.meta.url))
const probeRoot = resolve(scriptDir, '..')
const extensionRoot = resolve(probeRoot, '../../..')
const repoRoot = resolve(extensionRoot, '..')
const runsDir = resolve(probeRoot, 'runs')

/** 冻结摘录上限（字）；synopsis 再截 120。 */
const FREEZE_EXCERPT_MAX = 2000

type FrozenCandidate = {
  id: string
  type: MemoryItem['type']
  title: string
  domain: string
  date: string
  note: string
  excerpt: string
  keywordScore: number | null
  semanticCosine: number | null
  rrfRank: number | null
  siblingKey: string
}

type FrozenCase = {
  personaId: string
  taskId: string
  clue: string
  clueType: UserSimClueType
  goldId: string | null
  goldSiblingKey: string | null
  unionIds: string[]
  candidates: FrozenCandidate[]
  fullRankedIds: string[]
  ftsRankedIds: string[]
  fullRankStrict: number | null
  fullRankAdjusted: number | null
  ftsRankStrict: number | null
  ftsRankAdjusted: number | null
  goldInUnion: boolean
  goldInNeighborhood: boolean
  keywordLeader: ReturnType<typeof detectKeywordLeader>
}

type TypeBucket = {
  clueType: string
  positive: number
  salvageableRankGt5: number
  inUnionNotInNb: number
  rank6to50: number
}

function resolveGitHead(): string {
  try {
    return execSync('git rev-parse HEAD', { cwd: repoRoot, encoding: 'utf8' }).trim()
  } catch {
    return 'unknown'
  }
}

function clipExcerpt(text: string): string {
  if (text.length <= FREEZE_EXCERPT_MAX) return text
  return `${text.slice(0, FREEZE_EXCERPT_MAX - 1)}…`
}

function hitAt(rank: number | null, k: number): boolean {
  return rank !== null && rank <= k
}

function mrrOf(rank: number | null): number {
  return rank === null ? 0 : 1 / rank
}

function emptyBucket(clueType: string): TypeBucket {
  return {
    clueType,
    positive: 0,
    salvageableRankGt5: 0,
    inUnionNotInNb: 0,
    rank6to50: 0
  }
}

export async function run(): Promise<{ phase0GatePass: boolean; summaryPath: string }> {
  const head = resolveGitHead()
  const startedAt = new Date()
  const frozenCases: FrozenCase[] = []

  let totalCases = 0
  let rankedIdsMatchFull = 0
  let positiveCount = 0
  let negativeCount = 0

  // A0 FULL
  let fullR1 = 0
  let fullR5 = 0
  let fullMrr = 0
  let fullR1Adj = 0
  let fullR5Adj = 0
  let fullMrrAdj = 0
  let fullNegFh = 0

  // S5 FTS
  let ftsR1 = 0
  let ftsR5 = 0
  let ftsMrr = 0
  let ftsR1Adj = 0
  let ftsR5Adj = 0
  let ftsMrrAdj = 0
  let ftsNegFh = 0

  const byType = new Map<string, TypeBucket>()
  let salvageableAll = 0
  let salvageableAssocVague = 0
  let inUnionNotInNbAll = 0
  let rank6to50All = 0
  let goldInUnionAll = 0

  if (USER_SIM_PERSONAS.length !== 13) {
    throw new Error(`期望 13 persona，实际 ${USER_SIM_PERSONAS.length}`)
  }

  for (const persona of USER_SIM_PERSONAS) {
    const data = generateUserSimDataset({ seed: SEED, endIso: END_ISO, personaId: persona.id })
    const problems = validateUserSimDataset(data)
    if (problems.length > 0) {
      throw new Error(`user-sim validate failed for ${persona.id}: ${problems.join('; ')}`)
    }
    const tasks = toStage2Tasks(data)
    const queryByTaskId = new Map<string, (typeof data.groundTruth.queries)[number]>(
      data.groundTruth.queries.map(q => [`${data.meta.persona}:${q.id}`, q])
    )

    for (const task of tasks) {
      totalCases += 1
      const baseline = await runStage2Case({
        task,
        corpus: data.memoryItems,
        nowMs: NOW_MS
      })
      const q = queryByTaskId.get(task.id)
      const clueType: UserSimClueType = q?.type ?? (task.tier === 'negative' ? 'negative' : 'vague')

      const shared = buildSharedPools({
        clue: task.clue,
        items: [...data.memoryItems],
        task
      })

      const fullPipe = await runFullViaFuseHybrid({
        clue: task.clue,
        items: [...data.memoryItems],
        filterClue: shared.filterClue,
        parsed: shared.parsed,
        embeddingAnchor: task.embeddingAnchor,
        queryVector: shared.queryVector
      })

      const fullMatch =
        baseline.rankedIds.length === fullPipe.rankedIds.length &&
        baseline.rankedIds.every((id, i) => id === fullPipe.rankedIds[i])
      if (!fullMatch) {
        console.error('HARD FAIL: FULL rankedIds ≠ runStage2Case', {
          persona: persona.id,
          taskId: task.id,
          baseline: baseline.rankedIds,
          full: fullPipe.rankedIds
        })
        throw new Error(`硬验收失败：首个不一致案 ${persona.id} / ${task.id}`)
      }
      rankedIdsMatchFull += 1

      // 并集：按 RRF 序（无 RRF 命中的并集成员追加在后）
      const unionSet = new Set<string>()
      for (const m of shared.keywordScored) unionSet.add(m.item.id)
      for (const m of shared.semanticScored) unionSet.add(m.item.id)
      const rrfIndex = new Map(shared.rrfOrder.map((id, i) => [id, i + 1]))
      const unionOrdered: string[] = []
      for (const id of shared.rrfOrder) {
        if (unionSet.has(id)) {
          unionOrdered.push(id)
          unionSet.delete(id)
        }
      }
      for (const id of unionSet) unionOrdered.push(id)

      const candidates: FrozenCandidate[] = unionOrdered.map(id => {
        const item = shared.itemsById.get(id)!
        return {
          id,
          type: item.type,
          title: itemTitle(item),
          domain: itemDomain(item),
          date: itemDate(item),
          note: itemNote(item),
          excerpt: clipExcerpt(itemExcerptText(item)),
          keywordScore: shared.keywordScoreById.get(id) ?? null,
          semanticCosine: shared.cosineById.get(id) ?? null,
          rrfRank: rrfIndex.get(id) ?? null,
          siblingKey: dupKeyOf(item)
        }
      })

      const ftsRankedIds = runFtsOnlyRankedIds(shared.keywordScored)
      const keywordLeader = detectKeywordLeader(shared.keywordScored)

      const goldId = task.targetId
      let fullRankStrict: number | null = null
      let fullRankAdjusted: number | null = null
      let ftsRankStrict: number | null = null
      let ftsRankAdjusted: number | null = null
      let goldSiblingKey: string | null = null
      let goldInUnion = false
      let goldInNeighborhood = false

      const isNegative = task.tier === 'negative' || goldId == null
      if (isNegative) {
        negativeCount += 1
        if (fullPipe.rankedIds.length > 0) fullNegFh += 1
        if (ftsRankedIds.length > 0) ftsNegFh += 1
      } else {
        positiveCount += 1
        const targetId = goldId!
        const goldItem = shared.itemsById.get(targetId)
        goldSiblingKey = goldItem ? dupKeyOf(goldItem) : null
        goldInUnion = unionOrdered.includes(targetId)
        goldInNeighborhood = fullPipe.rankedIds.includes(targetId)
        fullRankStrict = rankOfGold(fullPipe.rankedIds, targetId)
        fullRankAdjusted = computeAdjustedRank(fullPipe.rankedIds, targetId, shared.itemsById)
        ftsRankStrict = rankOfGold(ftsRankedIds, targetId)
        ftsRankAdjusted = computeAdjustedRank(ftsRankedIds, targetId, shared.itemsById)

        if (hitAt(fullRankStrict, 1)) fullR1 += 1
        if (hitAt(fullRankStrict, 5)) fullR5 += 1
        fullMrr += mrrOf(fullRankStrict)
        if (hitAt(fullRankAdjusted, 1)) fullR1Adj += 1
        if (hitAt(fullRankAdjusted, 5)) fullR5Adj += 1
        fullMrrAdj += mrrOf(fullRankAdjusted)

        if (hitAt(ftsRankStrict, 1)) ftsR1 += 1
        if (hitAt(ftsRankStrict, 5)) ftsR5 += 1
        ftsMrr += mrrOf(ftsRankStrict)
        if (hitAt(ftsRankAdjusted, 1)) ftsR1Adj += 1
        if (hitAt(ftsRankAdjusted, 5)) ftsR5Adj += 1
        ftsMrrAdj += mrrOf(ftsRankAdjusted)

        if (goldInUnion) goldInUnionAll += 1
        const salvageable = goldInUnion && (fullRankStrict === null || fullRankStrict > 5)
        if (salvageable) {
          salvageableAll += 1
          if (clueType === 'associative' || clueType === 'vague') {
            salvageableAssocVague += 1
          }
        }
        if (goldInUnion && !goldInNeighborhood) inUnionNotInNbAll += 1
        if (fullRankStrict !== null && fullRankStrict >= 6 && fullRankStrict <= 50) {
          rank6to50All += 1
        }

        let bucket = byType.get(clueType)
        if (!bucket) {
          bucket = emptyBucket(clueType)
          byType.set(clueType, bucket)
        }
        bucket.positive += 1
        if (salvageable) bucket.salvageableRankGt5 += 1
        if (goldInUnion && !goldInNeighborhood) bucket.inUnionNotInNb += 1
        if (fullRankStrict !== null && fullRankStrict >= 6 && fullRankStrict <= 50) {
          bucket.rank6to50 += 1
        }
      }

      frozenCases.push({
        personaId: persona.id,
        taskId: task.id,
        clue: task.clue,
        clueType,
        goldId,
        goldSiblingKey,
        unionIds: unionOrdered,
        candidates,
        fullRankedIds: fullPipe.rankedIds,
        ftsRankedIds,
        fullRankStrict,
        fullRankAdjusted,
        ftsRankStrict,
        ftsRankAdjusted,
        goldInUnion,
        goldInNeighborhood,
        keywordLeader
      })
    }

    console.log(`[phase0] ${persona.id} cases=${tasks.length}`)
  }

  if (totalCases !== EXPECTED_CASES || rankedIdsMatchFull !== EXPECTED_CASES) {
    throw new Error(
      `硬验收数量不符：total=${totalCases} match=${rankedIdsMatchFull} expected=${EXPECTED_CASES}`
    )
  }

  const pos = Math.max(positiveCount, 1)
  const salvageableAssocVagueRate = salvageableAssocVague / pos
  const phase0GatePass = salvageableAssocVagueRate >= 0.05

  const typeRows = [...byType.values()].sort((a, b) => a.clueType.localeCompare(b.clueType))

  const summary = {
    schemaVersion: 1,
    kind: 'sane-synopsis-phase0',
    head,
    startedAt: startedAt.toISOString(),
    finishedAt: new Date().toISOString(),
    seed: SEED,
    endIso: END_ISO,
    nowMs: NOW_MS,
    hardAccept: {
      totalCases,
      rankedIdsMatchFull,
      ok: rankedIdsMatchFull === EXPECTED_CASES
    },
    counts: {
      positive: positiveCount,
      negative: negativeCount,
      goldInUnion: goldInUnionAll,
      salvageableAll,
      salvageableAssocVague,
      salvageableAssocVagueRate,
      inUnionNotInNbAll,
      rank6to50All,
      rank6to50OfPositiveRate: rank6to50All / pos
    },
    ceilingByType: typeRows.map(b => ({
      ...b,
      salvageableRateOfType: b.positive > 0 ? b.salvageableRankGt5 / b.positive : 0,
      salvageableRateOfAllPositive: b.salvageableRankGt5 / pos,
      rank6to50RateOfType: b.positive > 0 ? b.rank6to50 / b.positive : 0
    })),
    phase0Gate: {
      rule: 'associative+vague salvageable / positives >= 5%',
      salvageableAssocVague,
      positiveCount,
      rate: salvageableAssocVagueRate,
      pass: phase0GatePass
    },
    arms: {
      A0_FULL: {
        rAt1Strict: fullR1 / pos,
        rAt5Strict: fullR5 / pos,
        mrrStrict: fullMrr / pos,
        rAt1Adjusted: fullR1Adj / pos,
        rAt5Adjusted: fullR5Adj / pos,
        mrrAdjusted: fullMrrAdj / pos,
        rAt1Count: fullR1,
        rAt5Count: fullR5,
        negFH: fullNegFh,
        negDenom: negativeCount
      },
      S5_FTS: {
        rAt1Strict: ftsR1 / pos,
        rAt5Strict: ftsR5 / pos,
        mrrStrict: ftsMrr / pos,
        rAt1Adjusted: ftsR1Adj / pos,
        rAt5Adjusted: ftsR5Adj / pos,
        mrrAdjusted: ftsMrrAdj / pos,
        rAt1Count: ftsR1,
        rAt5Count: ftsR5,
        negFH: ftsNegFh,
        negDenom: negativeCount
      }
    },
    freezeFormat: {
      path: 'runs/frozen-candidates.json',
      excerptMaxChars: FREEZE_EXCERPT_MAX,
      unionOrder: 'RRF order then residual union members',
      note: 'candidates[] 含 id/type/title/domain/date/note/excerpt/keywordScore/semanticCosine/rrfRank/siblingKey'
    }
  }

  mkdirSync(runsDir, { recursive: true })
  const freezePath = resolve(runsDir, 'frozen-candidates.json')
  const summaryPath = resolve(runsDir, 'phase0-summary.json')

  writeFileSync(
    freezePath,
    `${JSON.stringify(
      {
        schemaVersion: 1,
        kind: 'sane-synopsis-frozen-candidates',
        head,
        seed: SEED,
        endIso: END_ISO,
        nowMs: NOW_MS,
        caseCount: frozenCases.length,
        cases: frozenCases
      },
      null,
      2
    )}\n`,
    'utf8'
  )
  writeFileSync(summaryPath, `${JSON.stringify(summary, null, 2)}\n`, 'utf8')

  console.log(`\n硬验收: PASS (${rankedIdsMatchFull}/${totalCases})`)
  console.log(
    `天花板: salvageableAll=${salvageableAll} assoc+vague=${salvageableAssocVague} (${(salvageableAssocVagueRate * 100).toFixed(2)}% of positives)`
  )
  console.log(`Phase0 门: ${phase0GatePass ? 'PASS' : 'FAIL'} (阈值 ≥5%)`)
  console.log(
    `A0 R@5=${(fullR5 / pos).toFixed(4)} (${fullR5}/${positiveCount}) negFH=${fullNegFh}/${negativeCount}`
  )
  console.log(
    `S5 R@5=${(ftsR5 / pos).toFixed(4)} (${ftsR5}/${positiveCount}) negFH=${ftsNegFh}/${negativeCount}`
  )
  console.log('byType:')
  for (const b of typeRows) {
    console.log(
      `  ${b.clueType}\tpos=${b.positive}\tsalv=${b.salvageableRankGt5}\tunionNotNb=${b.inUnionNotInNb}\trank6-50=${b.rank6to50}`
    )
  }
  console.log(`wrote → ${freezePath}`)
  console.log(`wrote → ${summaryPath}`)

  return { phase0GatePass, summaryPath }
}
