/**
 * AG-OPT-03 Batch 3A：validation-2026-12-07 冻结集。
 * 现有语料（corpusSeed=42）+ 确定性模板重采样线索；排除 E3 留出集 clueId / 线索文本哈希。
 * 不调 LLM。
 */

import { execSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'

import type { MemoryItem } from '@/core/memory/memory-item'
import {
  generateUserSimDataset,
  type UserSimClueType,
  type UserSimQuery
} from '../user-sim/generate'
import {
  USER_SIM_NEGATIVE_TOPICS,
  USER_SIM_PERSONAS,
  USER_SIM_TOPICS,
  type SimPersona,
  type SimTopic
} from '../user-sim/personas'
import {
  RAG_MS_CORPUS_SEED,
  RAG_MS_END_ISO,
  RAG_MS_FALSE_MEMORY_TRANSFORMS,
  RAG_MS_FROZEN_DIR,
  RAG_MS_NOW_MS,
  type RagMsFalseMemoryTransform,
  type RagMsStratum
} from './constants'
import { FALSE_MEMORY_RULES, generateFalseMemoryForPersona } from './false-memory'
import { sha256File, sha256Text, stableStringify } from './hash-util'
import { holdoutContentSha256, loadFrozenHoldoutClues } from './holdout-split'
import { pickIndex, seededRng } from './rng'
import { stratumFromQueryType } from './stratum'
import type { FrozenClue } from './types'

/** 验证集采样种子（与 E3 splitSeed / corpusSeed 分离）。 */
export const VALIDATION_2026_12_07_SEED = 20261207 as const

export const VALIDATION_2026_12_07_DIR = resolve(RAG_MS_FROZEN_DIR, 'validation-2026-12-07')
export const VALIDATION_2026_12_07_CLUES_PATH = resolve(VALIDATION_2026_12_07_DIR, 'clues.json')
export const VALIDATION_2026_12_07_MANIFEST_PATH = resolve(
  VALIDATION_2026_12_07_DIR,
  'manifest.json'
)

export const VALIDATION_GENERATION_METHOD =
  'deterministic-user-sim-templates-on-frozen-corpus;corpusSeed=42;validationSeed=20261207;exclude=holdoutClueId|holdoutClueTextSha256;no-llm'

export type Validation20261207Manifest = {
  schemaVersion: 1
  kind: 'rag-memorysim-validation-2026-12-07'
  createdAt: string
  codeHead: string
  validationSeed: number
  corpusSeed: number
  endIso: string
  generationMethod: string
  holdoutExcluded: {
    contentSha256: string
    n: number
    byClueId: number
    byClueTextHash: number
  }
  cluesPath: string
  cluesSha256: string
  clueCount: number
  stratumCounts: Record<RagMsStratum, number>
  falseMemoryTransformCounts: Record<RagMsFalseMemoryTransform, number>
  notes: string[]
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

function topicById(id: string): SimTopic | undefined {
  return USER_SIM_TOPICS.find(t => t.id === id)
}

function clueTextHash(clue: string): string {
  return sha256Text(clue)
}

function weeksAgo(savedIso: string): number {
  const saved = Date.parse(savedIso)
  const weeks = Math.max(1, Math.round((RAG_MS_NOW_MS - saved) / (7 * 86400000)))
  return weeks
}

function scenesForPersona(persona: SimPersona, topicId: string): string[] {
  const matched = persona.projects.filter(p => p.topics.includes(topicId))
  const pool = matched.length > 0 ? matched : persona.projects
  const scenes = pool.flatMap(p => p.scenes)
  return scenes.length > 0 ? scenes : ['a while back', 'during a busy week', 'late one evening']
}

function planForPersona(personaId: string): UserSimClueType[] {
  return personaId === 'scene-memory-user'
    ? [
        ...Array<UserSimClueType>(8).fill('concrete'),
        ...Array<UserSimClueType>(12).fill('paraphrase'),
        ...Array<UserSimClueType>(28).fill('associative'),
        ...Array<UserSimClueType>(10).fill('temporal'),
        ...Array<UserSimClueType>(10).fill('vague'),
        ...Array<UserSimClueType>(12).fill('negative')
      ]
    : [
        ...Array<UserSimClueType>(16).fill('concrete'),
        ...Array<UserSimClueType>(16).fill('paraphrase'),
        ...Array<UserSimClueType>(16).fill('associative'),
        ...Array<UserSimClueType>(10).fill('temporal'),
        ...Array<UserSimClueType>(10).fill('vague'),
        ...Array<UserSimClueType>(12).fill('negative')
      ]
}

/** 从冻结语料 + GT 方面/主题，用 validationSeed 重采样线索（模板与 user-sim 同族）。 */
function resampleQueriesForPersona(input: {
  persona: SimPersona
  items: readonly MemoryItem[]
  itemTopics: Record<string, string>
  itemAspects: Record<string, string>
  validationSeed: number
}): UserSimQuery[] {
  const { persona, items, itemTopics, itemAspects, validationSeed } = input
  const rng = seededRng(`val-query:${persona.id}`, validationSeed)
  const pick = <T>(arr: readonly T[]): T => arr[pickIndex(rng, arr.length)]!
  const alive = items.filter(i => !i.deletedAt)
  const usedTargets = new Set<string>()
  const pickTarget = (): MemoryItem => {
    const pool = alive.filter(i => !usedTargets.has(i.id))
    const chosen = pool.length > 0 ? pick(pool) : pick(alive)
    usedTargets.add(chosen.id)
    return chosen
  }
  const queries: UserSimQuery[] = []
  const plan = planForPersona(persona.id)
  let negTopicCursor = 0
  const negTopics = [...USER_SIM_NEGATIVE_TOPICS]
  for (let i = 0; i < negTopics.length; i += 1) {
    const j = pickIndex(rng, negTopics.length)
    ;[negTopics[i], negTopics[j]] = [negTopics[j]!, negTopics[i]!]
  }

  plan.forEach((type, idx) => {
    const qid = `q-${String(idx + 1).padStart(3, '0')}`
    // 验证集措辞变体：避免与 E3 留出集同文哈希大面积撞车（仍确定性、无 LLM）
    const surface = pickIndex(rng, 3)
    if (type === 'negative') {
      const nt = negTopics[negTopicCursor % negTopics.length]!
      negTopicCursor += 1
      const negClues = [
        `did I ever save anything on ${nt.label}? I can't find it`,
        `looking for a note about ${nt.label} that was never in my vault`,
        `the ${nt.label} page I thought I bookmarked but probably didn't`
      ]
      queries.push({
        id: qid,
        type,
        clue: negClues[surface]!,
        targetId: null,
        note: `validation-negative label=${nt.label}`,
        distractors: []
      })
      return
    }
    const it = pickTarget()
    const topicId = itemTopics[it.id] ?? 'unknown'
    const aspect = itemAspects[it.id] ?? it.clues.title ?? 'topic'
    const topic = topicById(topicId)
    const label = topic?.label ?? topicId.replace(/-/g, ' ')
    const kindWord = it.type === 'text_excerpt' ? 'excerpt' : 'page'
    let clue: string
    if (type === 'concrete') {
      const concretes = [
        `the ${kindWord} about ${aspect}`,
        `find my ${kindWord} on ${aspect}`,
        `saved ${kindWord} covering ${aspect}`
      ]
      clue = concretes[surface]!
    } else if (type === 'paraphrase') {
      const aspect2 = aspect.replace('recall', 'remembering').replace('ranking', 'ordering')
      const paraphrases = [
        `that write-up covering ${aspect2} in ${label}`,
        `the piece that explained ${aspect2} within ${label}`,
        `need the ${label} article that went over ${aspect2}`
      ]
      clue = paraphrases[surface]!
    } else if (type === 'associative') {
      const scenes = scenesForPersona(persona, topicId)
      const scene = pick(scenes)
      const variants = [
        `the page I saved ${scene}`,
        `that thing I bookmarked ${scene} — I need it again`,
        `the one I kept coming back to ${scene}`,
        `whatever I stashed ${scene} related to this`
      ]
      clue = variants[pickIndex(rng, variants.length)]!
    } else if (type === 'temporal') {
      const weeks = weeksAgo(it.createdAt)
      const shown = persona.id === 'misremembering-user' ? weeks + 2 : weeks
      const temporals = [
        `the one on ${label} from about ${shown} weeks ago`,
        `${label} item I saved roughly ${shown} weeks back`,
        `around ${shown} weeks ago — the ${label} save`
      ]
      clue = temporals[surface]!
    } else if (type === 'vague' && persona.id === 'misremembering-user') {
      const neighborIds = persona.topicIds.filter(id => id !== topicId)
      const neighbor = neighborIds.length > 0 ? topicById(pick(neighborIds)) : topic
      const vagueMis = [
        `that thing about ${neighbor?.label ?? label} I saved`,
        `something on ${neighbor?.label ?? label} from my saves`,
        `my old save touching ${neighbor?.label ?? label}`
      ]
      clue = vagueMis[surface]!
    } else {
      const vagues = [
        `that thing about ${label} I saved`,
        `something I kept on ${label}`,
        `my save related to ${label}`
      ]
      clue = vagues[surface]!
    }
    const distractors = alive
      .filter(x => x.id !== it.id && itemTopics[x.id] === topicId && itemAspects[x.id] === aspect)
      .map(x => x.id)
      .slice(0, 5)
    queries.push({
      id: qid,
      type,
      clue,
      targetId: it.id,
      note: `validation-resample aspect=${aspect} topic=${topicId}`,
      distractors
    })
  })
  return queries
}

export function buildValidation20261207Dataset(input: { repoRoot: string }): {
  clues: FrozenClue[]
  manifest: Validation20261207Manifest
} {
  const holdout = loadFrozenHoldoutClues()
  const holdoutIds = new Set(holdout.map(c => c.id))
  const holdoutTextHashes = new Set(holdout.map(c => clueTextHash(c.clue)))
  let excludedById = 0
  let excludedByText = 0

  const all: FrozenClue[] = []
  const fmCounts: Record<RagMsFalseMemoryTransform, number> = {
    author_replace: 0,
    source_confuse: 0,
    time_shift: 0,
    detail_drop: 0,
    weak_assoc: 0
  }

  for (const persona of USER_SIM_PERSONAS) {
    const data = generateUserSimDataset({
      seed: RAG_MS_CORPUS_SEED,
      endIso: RAG_MS_END_ISO,
      personaId: persona.id
    })
    const frozenPath = resolve(RAG_MS_FROZEN_DIR, `corpus-${persona.id}.json`)
    if (!existsSync(frozenPath)) {
      throw new Error(`missing_frozen_corpus:${persona.id}`)
    }
    const frozenItems = JSON.parse(readFileSync(frozenPath, 'utf8')) as MemoryItem[]
    const frozenIds = new Set(frozenItems.map(i => i.id))
    const genIds = new Set(data.memoryItems.map(i => i.id))
    if (frozenIds.size !== genIds.size || [...frozenIds].some(id => !genIds.has(id))) {
      throw new Error(`frozen_corpus_mismatch:${persona.id}`)
    }

    const queries = resampleQueriesForPersona({
      persona,
      items: frozenItems,
      itemTopics: data.groundTruth.itemTopics,
      itemAspects: data.groundTruth.itemAspects,
      validationSeed: VALIDATION_2026_12_07_SEED
    })

    const positives: UserSimQuery[] = []
    for (const q of queries) {
      const id = `val-2026-12-07:${persona.id}:${q.id}`
      const textHash = clueTextHash(q.clue)
      if (holdoutIds.has(id)) {
        excludedById += 1
        continue
      }
      // 亦排除与留出集同文本（即使 id 命名空间不同）
      if (holdoutTextHashes.has(textHash)) {
        excludedByText += 1
        continue
      }
      // 与旧 holdout 同形 id（无 val 前缀）若文本相同已在上条排除；这里再挡旧 id 空间误用
      const legacyId = `${persona.id}:${q.id}`
      if (holdoutIds.has(legacyId) && holdoutTextHashes.has(textHash)) {
        excludedById += 1
        continue
      }
      const clue: FrozenClue = {
        id,
        personaId: persona.id,
        clue: q.clue,
        targetId: q.targetId,
        stratum: stratumFromQueryType(q.type),
        sourceQueryType: q.type,
        split: 'holdout',
        distractors: q.distractors,
        note: q.note
      }
      all.push(clue)
      if (q.targetId && q.type !== 'negative') positives.push(q)
    }

    const fm = generateFalseMemoryForPersona({
      personaId: persona.id,
      positives,
      corpus: frozenItems,
      itemTopics: data.groundTruth.itemTopics,
      perTransform: 4
    })
    for (const row of fm) {
      const id = `val-2026-12-07:${persona.id}:fm-${row.transform}-${row.sourceClueId}`
      const textHash = clueTextHash(row.clue)
      if (holdoutIds.has(id)) {
        excludedById += 1
        continue
      }
      if (holdoutTextHashes.has(textHash)) {
        excludedByText += 1
        continue
      }
      fmCounts[row.transform] += 1
      all.push({
        id,
        personaId: persona.id,
        clue: row.clue,
        targetId: row.sourceTargetId,
        stratum: 'false-memory',
        sourceQueryType: 'false_memory',
        split: 'holdout',
        distractors: [],
        falseMemory: {
          transform: row.transform,
          sourceClueId: `val-2026-12-07:${persona.id}:${row.sourceClueId}`,
          sourceTargetId: row.sourceTargetId
        },
        note: row.note
      })
    }
  }

  all.sort((a, b) => a.id.localeCompare(b.id))
  mkdirSync(VALIDATION_2026_12_07_DIR, { recursive: true })
  writeFileSync(VALIDATION_2026_12_07_CLUES_PATH, `${stableStringify(all)}\n`, 'utf8')
  const cluesSha256 = sha256File(VALIDATION_2026_12_07_CLUES_PATH)

  const manifest: Validation20261207Manifest = {
    schemaVersion: 1,
    kind: 'rag-memorysim-validation-2026-12-07',
    createdAt: new Date().toISOString(),
    codeHead: resolveGitHead(input.repoRoot),
    validationSeed: VALIDATION_2026_12_07_SEED,
    corpusSeed: RAG_MS_CORPUS_SEED,
    endIso: RAG_MS_END_ISO,
    generationMethod: VALIDATION_GENERATION_METHOD,
    holdoutExcluded: {
      contentSha256: holdoutContentSha256(holdout),
      n: holdout.length,
      byClueId: excludedById,
      byClueTextHash: excludedByText
    },
    cluesPath: 'frozen/validation-2026-12-07/clues.json',
    cluesSha256,
    clueCount: all.length,
    stratumCounts: countStrata(all),
    falseMemoryTransformCounts: fmCounts,
    notes: [
      'Batch 3A：仅冻结+完整性校验；禁止在本集上调参或跑选型指标',
      '生成零 LLM；模板与 user-sim 同族，validationSeed 重采样目标与措辞',
      `falseMemoryRules keys=${RAG_MS_FALSE_MEMORY_TRANSFORMS.join(',')}`,
      ...Object.entries(FALSE_MEMORY_RULES).map(([k, v]) => `fmRule:${k}:${v.slice(0, 40)}…`)
    ]
  }
  writeFileSync(VALIDATION_2026_12_07_MANIFEST_PATH, `${stableStringify(manifest)}\n`, 'utf8')
  return { clues: all, manifest }
}

export function loadValidation20261207Clues(): FrozenClue[] {
  return JSON.parse(readFileSync(VALIDATION_2026_12_07_CLUES_PATH, 'utf8')) as FrozenClue[]
}

export function loadValidation20261207Manifest(): Validation20261207Manifest {
  return JSON.parse(
    readFileSync(VALIDATION_2026_12_07_MANIFEST_PATH, 'utf8')
  ) as Validation20261207Manifest
}

/** 完整性：重算 sha256 与分档，并确认与留出集零交集。 */
export function assertValidation20261207Integrity(): {
  cluesSha256: string
  stratumCounts: Record<RagMsStratum, number>
  holdoutOverlapIds: number
  holdoutOverlapTextHashes: number
} {
  const clues = loadValidation20261207Clues()
  const manifest = loadValidation20261207Manifest()
  const recomputed = sha256File(VALIDATION_2026_12_07_CLUES_PATH)
  if (recomputed !== manifest.cluesSha256) {
    throw new Error(`validation_sha_mismatch:manifest=${manifest.cluesSha256} disk=${recomputed}`)
  }
  const preimage = holdoutContentSha256(clues)
  // clues 文件写入为 stableStringify+\\n；sha256File 已覆盖
  void preimage
  const strata = countStrata(clues)
  for (const key of Object.keys(strata) as RagMsStratum[]) {
    if (strata[key] !== manifest.stratumCounts[key]) {
      throw new Error(`validation_stratum_mismatch:${key}`)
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
    throw new Error(`validation_holdout_overlap:ids=${overlapIds} textHashes=${overlapText}`)
  }
  return {
    cluesSha256: recomputed,
    stratumCounts: strata,
    holdoutOverlapIds: overlapIds,
    holdoutOverlapTextHashes: overlapText
  }
}
