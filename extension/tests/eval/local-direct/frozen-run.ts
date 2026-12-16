/**
 * 本地直达探针 · 冻结集 validation-2026-12-07-v2 一次性验真（非生产代码）。
 *
 * 只跑一次；禁止据结果回头改词表/标准/校准集。不触碰 E3 holdout。
 */

import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'

import type { MemoryItem } from '@/core/memory/memory-item'

import { VALIDATION_2026_12_07_V2_CLUES_PATH } from '../rag-memorysim/validation-2026-12-07-v2'
import { RAG_MS_FROZEN_DIR, type RagMsStratum } from '../rag-memorysim/constants'
import type { FrozenClue } from '../rag-memorysim/types'
import { DEFAULT_PROBE_CONTEXT } from './eligibility'
import { evaluateDirectBothArms, type DirectHitVerdict } from './direct-hit'

export type FrozenStratumStats = {
  stratum: RagMsStratum
  total: number
  /** exact：正确直达覆盖（top===target） */
  correctDirect: number
  /** false-memory / negative：误直达 */
  misdirect: number
  fallback: number
  /** 直达率（任何直达） */
  directRate: number
  /** exact 覆盖率；非 exact 为 null */
  coverage: number | null
  /** 落回率 */
  fallbackRate: number
}

export type FrozenArmReport = {
  arm: 'A' | 'B'
  byStratum: FrozenStratumStats[]
  hardMisdirect: number
  exactCoverage: number
  precision: number
  misdirectCases: Array<{
    clueId: string
    stratum: RagMsStratum
    clue: string
    topId: string | null
    targetId: string | null
  }>
}

export type FrozenProbeReport = {
  cluesPath: string
  clueCount: number
  A: FrozenArmReport
  B: FrozenArmReport
}

function loadPersonaCorpus(personaId: string): MemoryItem[] {
  const frozenPath = resolve(RAG_MS_FROZEN_DIR, `corpus-${personaId}.json`)
  if (!existsSync(frozenPath)) {
    throw new Error(`missing_frozen_corpus:${personaId}`)
  }
  return JSON.parse(readFileSync(frozenPath, 'utf8')) as MemoryItem[]
}

function loadValidationV2Clues(): FrozenClue[] {
  if (!existsSync(VALIDATION_2026_12_07_V2_CLUES_PATH)) {
    throw new Error(`missing_validation_v2:${VALIDATION_2026_12_07_V2_CLUES_PATH}`)
  }
  return JSON.parse(readFileSync(VALIDATION_2026_12_07_V2_CLUES_PATH, 'utf8')) as FrozenClue[]
}

function emptyStratum(stratum: RagMsStratum): FrozenStratumStats {
  return {
    stratum,
    total: 0,
    correctDirect: 0,
    misdirect: 0,
    fallback: 0,
    directRate: 0,
    coverage: stratum === 'exact' ? 0 : null,
    fallbackRate: 0
  }
}

function finalizeStratum(s: FrozenStratumStats): FrozenStratumStats {
  const direct = s.correctDirect + s.misdirect
  return {
    ...s,
    directRate: s.total === 0 ? 0 : direct / s.total,
    coverage: s.stratum === 'exact' ? (s.total === 0 ? 0 : s.correctDirect / s.total) : null,
    fallbackRate: s.total === 0 ? 0 : s.fallback / s.total
  }
}

function summarizeArm(
  arm: 'A' | 'B',
  clues: readonly FrozenClue[],
  pick: (both: { A: DirectHitVerdict; B: DirectHitVerdict }) => DirectHitVerdict
): FrozenArmReport {
  const strata: RagMsStratum[] = [
    'exact',
    'semi-vague',
    'vague-associative',
    'false-memory',
    'negative'
  ]
  const by = new Map<RagMsStratum, FrozenStratumStats>(strata.map(s => [s, emptyStratum(s)]))
  const misdirectCases: FrozenArmReport['misdirectCases'] = []
  let correctDirectAll = 0
  let directAll = 0

  const corpusCache = new Map<string, MemoryItem[]>()

  for (const clue of clues) {
    let corpus = corpusCache.get(clue.personaId)
    if (!corpus) {
      corpus = loadPersonaCorpus(clue.personaId)
      corpusCache.set(clue.personaId, corpus)
    }
    const both = evaluateDirectBothArms({
      clue: clue.clue,
      corpus,
      context: DEFAULT_PROBE_CONTEXT
    })
    const v = pick(both)
    const bucket = by.get(clue.stratum)!
    bucket.total += 1

    if (!v.isDirect) {
      bucket.fallback += 1
      continue
    }

    directAll += 1
    const isFalseMemoryOrNegative = clue.stratum === 'false-memory' || clue.stratum === 'negative'
    const idMatch = clue.targetId !== null && v.topId === clue.targetId

    if (isFalseMemoryOrNegative || !idMatch) {
      // negative / false-memory 直达一律误直达；其余档直达但 id 不符亦计误直达（进清单）
      if (isFalseMemoryOrNegative || clue.stratum === 'exact') {
        bucket.misdirect += 1
        misdirectCases.push({
          clueId: clue.id,
          stratum: clue.stratum,
          clue: clue.clue,
          topId: v.topId,
          targetId: clue.targetId
        })
      } else {
        // 其它档只报落回率为主；若意外直达且 id 不符，仍记 misdirect 便于审计
        bucket.misdirect += 1
        misdirectCases.push({
          clueId: clue.id,
          stratum: clue.stratum,
          clue: clue.clue,
          topId: v.topId,
          targetId: clue.targetId
        })
      }
    } else {
      bucket.correctDirect += 1
      correctDirectAll += 1
    }
  }

  const byStratum = strata.map(s => finalizeStratum(by.get(s)!))
  const hardMisdirect = misdirectCases.filter(
    c => c.stratum === 'false-memory' || c.stratum === 'negative'
  ).length
  const exact = by.get('exact')!
  const exactCoverage = exact.total === 0 ? 0 : exact.correctDirect / exact.total
  const precision = directAll === 0 ? 1 : correctDirectAll / directAll

  return {
    arm,
    byStratum,
    hardMisdirect,
    exactCoverage,
    precision,
    misdirectCases
  }
}

/** 一次性跑冻结集双臂。 */
export function runFrozenValidationProbe(): FrozenProbeReport {
  const clues = loadValidationV2Clues()
  return {
    cluesPath: VALIDATION_2026_12_07_V2_CLUES_PATH,
    clueCount: clues.length,
    A: summarizeArm('A', clues, both => both.A),
    B: summarizeArm('B', clues, both => both.B)
  }
}
