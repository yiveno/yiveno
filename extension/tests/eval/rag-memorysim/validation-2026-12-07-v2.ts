/**
 * AG-OPT-03：validation-2026-12-07-v2。
 * 自 v1 冻结包拷贝；仅重生 negative 档短式模板（对齐开发集、只用 label 填槽），
 * 避开 E3 留出同文哈希；其余四档线索字节级保留。
 */

import { execSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'

import type { MemoryItem } from '@/core/memory/memory-item'
import {
  itemCorroboratesContentTerms,
  retrievalContentTerms
} from '@/core/recall/content-term-corroboration'
import { parseRecallClue } from '@/core/recall/parse-recall-clue'

import {
  RAG_MS_CORPUS_SEED,
  RAG_MS_END_ISO,
  RAG_MS_FROZEN_DIR,
  RAG_MS_NOW_MS,
  type RagMsFalseMemoryTransform,
  type RagMsStratum
} from './constants'
import { sha256File, sha256Text, stableStringify } from './hash-util'
import { holdoutContentSha256, loadFrozenHoldoutClues } from './holdout-split'
import type { FrozenClue } from './types'
import {
  VALIDATION_2026_12_07_CLUES_PATH,
  VALIDATION_2026_12_07_MANIFEST_PATH,
  loadValidation20261207Clues,
  loadValidation20261207Manifest,
  type Validation20261207Manifest
} from './validation-2026-12-07'

export const VALIDATION_2026_12_07_V2_DIR = resolve(RAG_MS_FROZEN_DIR, 'validation-2026-12-07-v2')
export const VALIDATION_2026_12_07_V2_CLUES_PATH = resolve(
  VALIDATION_2026_12_07_V2_DIR,
  'clues.json'
)
export const VALIDATION_2026_12_07_V2_MANIFEST_PATH = resolve(
  VALIDATION_2026_12_07_V2_DIR,
  'manifest.json'
)

/** 开发集短式同族；the→that 避开 E3 留出同文哈希。 */
export const VALIDATION_V2_NEGATIVE_TEMPLATE =
  'that thing about ${label} I saved a while ago' as const

export const VALIDATION_V2_GENERATION_METHOD =
  'v1-clues-copy;negative-only-rewrite=dev-shortform(that-thing-about-label);corpusSeed=42;validationSeed=20261207;exclude=holdoutClueId|holdoutClueTextSha256;no-llm'

export type Validation20261207V2Manifest = Omit<
  Validation20261207Manifest,
  'kind' | 'generationMethod' | 'cluesPath'
> & {
  kind: 'rag-memorysim-validation-2026-12-07-v2'
  generationMethod: string
  cluesPath: string
  sourcePack: {
    kind: 'rag-memorysim-validation-2026-12-07'
    cluesSha256: string
    negativeTemplate: typeof VALIDATION_V2_NEGATIVE_TEMPLATE
  }
  negativeQuality: {
    contentTermsMean: number
    functionWordFalseCorroborationRate: number
    fullFalseCorroborationRate: number
    negativeCount: number
  }
}

function emptyStratumCounts(): Record<RagMsStratum, number> {
  return {
    exact: 0,
    'semi-vague': 0,
    'vague-associative': 0,
    'false-memory': 0,
    negative: 0
  }
}

function countStrata(clues: readonly FrozenClue[]): Record<RagMsStratum, number> {
  const out = emptyStratumCounts()
  for (const c of clues) out[c.stratum] += 1
  return out
}

function resolveGitHead(repoRoot: string): string {
  try {
    return execSync('git rev-parse HEAD', { cwd: repoRoot, encoding: 'utf8' }).trim()
  } catch {
    return 'unknown'
  }
}

function clueTextHash(clue: string): string {
  return sha256Text(clue)
}

function labelFromNegativeNote(note: string): string {
  const m = note.match(/label=(.+)$/)
  if (!m?.[1]?.trim()) {
    throw new Error(`validation_v2_missing_label_note:${note}`)
  }
  return m[1].trim()
}

/** 短式负例：仅 label 填槽。 */
export function buildValidationV2NegativeClue(label: string): string {
  return `that thing about ${label} I saved a while ago`
}

function tokenizeLabel(label: string): Set<string> {
  return new Set(
    label
      .toLowerCase()
      .split(/[^a-z0-9]+/i)
      .map(t => t.trim())
      .filter(Boolean)
  )
}

function loadPersonaCorpus(personaId: string): MemoryItem[] {
  const frozenPath = resolve(RAG_MS_FROZEN_DIR, `corpus-${personaId}.json`)
  if (!existsSync(frozenPath)) {
    throw new Error(`missing_frozen_corpus:${personaId}`)
  }
  return JSON.parse(readFileSync(frozenPath, 'utf8')) as MemoryItem[]
}

/**
 * 负例质量探针：规则 parse 后 contentTerms 均值 + 虚词假佐证通过率。
 * 虚词 = contentTerms 去掉 label 词面后的残留；任一残留词能撞上该 persona 语料即计通过。
 */
export function measureValidationV2NegativeQuality(clues: readonly FrozenClue[]): {
  contentTermsMean: number
  functionWordFalseCorroborationRate: number
  fullFalseCorroborationRate: number
  negativeCount: number
} {
  const negatives = clues.filter(c => c.stratum === 'negative')
  if (negatives.length === 0) {
    throw new Error('validation_v2_no_negatives')
  }
  const corpusByPersona = new Map<string, MemoryItem[]>()
  let termSum = 0
  let functionPass = 0
  let fullPass = 0
  for (const c of negatives) {
    const label = labelFromNegativeNote(c.note)
    const labelTokens = tokenizeLabel(label)
    const parsed = parseRecallClue(c.clue, { nowMs: RAG_MS_NOW_MS })
    const terms = retrievalContentTerms(parsed)
    termSum += terms.length
    const functionTerms = terms.filter(t => !labelTokens.has(t.toLowerCase()))
    let corpus = corpusByPersona.get(c.personaId)
    if (!corpus) {
      corpus = loadPersonaCorpus(c.personaId).filter(i => !i.deletedAt)
      corpusByPersona.set(c.personaId, corpus)
    }
    const fullHit = corpus.some(item => itemCorroboratesContentTerms(item, terms))
    const functionHit =
      functionTerms.length > 0 &&
      corpus.some(item => itemCorroboratesContentTerms(item, functionTerms))
    if (fullHit) fullPass += 1
    if (functionHit) functionPass += 1
  }
  return {
    contentTermsMean: termSum / negatives.length,
    functionWordFalseCorroborationRate: functionPass / negatives.length,
    fullFalseCorroborationRate: fullPass / negatives.length,
    negativeCount: negatives.length
  }
}

export function buildValidation20261207V2Dataset(input: { repoRoot: string }): {
  clues: FrozenClue[]
  manifest: Validation20261207V2Manifest
} {
  if (
    !existsSync(VALIDATION_2026_12_07_CLUES_PATH) ||
    !existsSync(VALIDATION_2026_12_07_MANIFEST_PATH)
  ) {
    throw new Error('validation_v1_missing')
  }
  const v1 = loadValidation20261207Clues()
  const v1Manifest = loadValidation20261207Manifest()
  const holdout = loadFrozenHoldoutClues()
  const holdoutIds = new Set(holdout.map(c => c.id))
  const holdoutTextHashes = new Set(holdout.map(c => clueTextHash(c.clue)))

  let negativeRewritten = 0
  const all: FrozenClue[] = v1.map(c => {
    if (c.stratum !== 'negative') {
      return c
    }
    const label = labelFromNegativeNote(c.note)
    const clue = buildValidationV2NegativeClue(label)
    const textHash = clueTextHash(clue)
    if (holdoutIds.has(c.id)) {
      throw new Error(`validation_v2_holdout_id_overlap:${c.id}`)
    }
    if (holdoutTextHashes.has(textHash)) {
      throw new Error(`validation_v2_holdout_text_overlap:${c.id}`)
    }
    negativeRewritten += 1
    return {
      ...c,
      clue,
      note: `validation-v2-negative label=${label}`
    }
  })

  if (negativeRewritten !== v1Manifest.stratumCounts.negative) {
    throw new Error(
      `validation_v2_negative_count_mismatch:rewritten=${negativeRewritten} expected=${v1Manifest.stratumCounts.negative}`
    )
  }

  // 非负例必须与 v1 同文（防误改）
  for (let i = 0; i < v1.length; i += 1) {
    const a = v1[i]!
    const b = all[i]!
    if (a.stratum === 'negative') continue
    if (a.id !== b.id || a.clue !== b.clue || a.targetId !== b.targetId) {
      throw new Error(`validation_v2_non_negative_drift:${a.id}`)
    }
  }

  const quality = measureValidationV2NegativeQuality(all)
  // 验收：均值回到开发集量级；虚词假佐证 < 0.20
  if (quality.contentTermsMean < 2.5 || quality.contentTermsMean > 4.5) {
    throw new Error(`validation_v2_content_terms_mean_out_of_band:${quality.contentTermsMean}`)
  }
  if (quality.functionWordFalseCorroborationRate >= 0.2) {
    throw new Error(
      `validation_v2_function_word_false_corroboration_too_high:${quality.functionWordFalseCorroborationRate}`
    )
  }

  mkdirSync(VALIDATION_2026_12_07_V2_DIR, { recursive: true })
  writeFileSync(VALIDATION_2026_12_07_V2_CLUES_PATH, `${stableStringify(all)}\n`, 'utf8')
  const cluesSha256 = sha256File(VALIDATION_2026_12_07_V2_CLUES_PATH)

  const fmCounts = { ...v1Manifest.falseMemoryTransformCounts } as Record<
    RagMsFalseMemoryTransform,
    number
  >

  const manifest: Validation20261207V2Manifest = {
    schemaVersion: 1,
    kind: 'rag-memorysim-validation-2026-12-07-v2',
    createdAt: new Date().toISOString(),
    codeHead: resolveGitHead(input.repoRoot),
    validationSeed: v1Manifest.validationSeed,
    corpusSeed: RAG_MS_CORPUS_SEED,
    endIso: RAG_MS_END_ISO,
    generationMethod: VALIDATION_V2_GENERATION_METHOD,
    holdoutExcluded: {
      contentSha256: holdoutContentSha256(holdout),
      n: holdout.length,
      byClueId: 0,
      byClueTextHash: 0
    },
    cluesPath: 'frozen/validation-2026-12-07-v2/clues.json',
    cluesSha256,
    clueCount: all.length,
    stratumCounts: countStrata(all),
    falseMemoryTransformCounts: fmCounts,
    sourcePack: {
      kind: 'rag-memorysim-validation-2026-12-07',
      cluesSha256: v1Manifest.cluesSha256,
      negativeTemplate: VALIDATION_V2_NEGATIVE_TEMPLATE
    },
    negativeQuality: quality,
    notes: [
      'AG-OPT-03：自 validation-2026-12-07 拷贝；仅重生 negative 短式（the→that 避 holdout 同文）',
      '其余四档线索不变；禁止在本集上调参；零 LLM',
      `negativeQuality contentTermsMean=${quality.contentTermsMean.toFixed(3)} functionWordFalseCorroborationRate=${quality.functionWordFalseCorroborationRate.toFixed(3)}`,
      ...v1Manifest.notes.filter(n => !n.startsWith('Batch 3A'))
    ]
  }
  writeFileSync(VALIDATION_2026_12_07_V2_MANIFEST_PATH, `${stableStringify(manifest)}\n`, 'utf8')
  return { clues: all, manifest }
}

export function loadValidation20261207V2Clues(): FrozenClue[] {
  return JSON.parse(readFileSync(VALIDATION_2026_12_07_V2_CLUES_PATH, 'utf8')) as FrozenClue[]
}

export function loadValidation20261207V2Manifest(): Validation20261207V2Manifest {
  return JSON.parse(
    readFileSync(VALIDATION_2026_12_07_V2_MANIFEST_PATH, 'utf8')
  ) as Validation20261207V2Manifest
}

export function assertValidation20261207V2Integrity(): {
  cluesSha256: string
  stratumCounts: Record<RagMsStratum, number>
  holdoutOverlapIds: number
  holdoutOverlapTextHashes: number
  nonNegativeDrift: number
  negativeQuality: Validation20261207V2Manifest['negativeQuality']
} {
  const clues = loadValidation20261207V2Clues()
  const manifest = loadValidation20261207V2Manifest()
  const recomputed = sha256File(VALIDATION_2026_12_07_V2_CLUES_PATH)
  if (recomputed !== manifest.cluesSha256) {
    throw new Error(
      `validation_v2_sha_mismatch:manifest=${manifest.cluesSha256} disk=${recomputed}`
    )
  }
  const strata = countStrata(clues)
  for (const key of Object.keys(strata) as RagMsStratum[]) {
    if (strata[key] !== manifest.stratumCounts[key]) {
      throw new Error(`validation_v2_stratum_mismatch:${key}`)
    }
  }
  const holdout = loadFrozenHoldoutClues()
  const holdoutIds = new Set(holdout.map(c => c.id))
  const holdoutText = new Set(holdout.map(c => clueTextHash(c.clue)))
  let overlapIds = 0
  let overlapText = 0
  for (const c of clues) {
    if (holdoutIds.has(c.id)) overlapIds += 1
    if (holdoutText.has(clueTextHash(c.clue))) overlapText += 1
  }
  if (overlapIds > 0 || overlapText > 0) {
    throw new Error(`validation_v2_holdout_overlap:ids=${overlapIds} textHashes=${overlapText}`)
  }

  const v1 = loadValidation20261207Clues()
  let nonNegativeDrift = 0
  if (v1.length !== clues.length) {
    throw new Error(`validation_v2_length_mismatch:v1=${v1.length} v2=${clues.length}`)
  }
  for (let i = 0; i < v1.length; i += 1) {
    const a = v1[i]!
    const b = clues[i]!
    if (a.id !== b.id) {
      throw new Error(`validation_v2_id_order_drift:${a.id} vs ${b.id}`)
    }
    if (a.stratum === 'negative') continue
    if (a.clue !== b.clue || a.targetId !== b.targetId || a.stratum !== b.stratum) {
      nonNegativeDrift += 1
    }
  }
  if (nonNegativeDrift > 0) {
    throw new Error(`validation_v2_non_negative_drift_count:${nonNegativeDrift}`)
  }

  const quality = measureValidationV2NegativeQuality(clues)
  return {
    cluesSha256: recomputed,
    stratumCounts: strata,
    holdoutOverlapIds: overlapIds,
    holdoutOverlapTextHashes: overlapText,
    nonNegativeDrift,
    negativeQuality: quality
  }
}
