/**
 * 冻结 user-sim 语料与线索集（开发/留出），写出 frozen/ + manifest 骨架。
 */

import { execSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'

import type { MemoryItem } from '@/core/memory/memory-item'
import { USER_SIM_PERSONAS } from '../user-sim/personas'
import { generateUserSimDataset, type UserSimQuery } from '../user-sim/generate'
import { validateUserSimDataset } from '../user-sim/validate'
import {
  RAG_MS_CORPUS_SEED,
  RAG_MS_END_ISO,
  RAG_MS_FALSE_MEMORY_TRANSFORMS,
  RAG_MS_FROZEN_DIR,
  RAG_MS_LLM_MODEL,
  RAG_MS_LLM_TEMPERATURE,
  RAG_MS_SPLIT_SEED,
  RAG_MS_EMBED_MODEL,
  RAG_MS_EMBED_CACHE_PATH,
  type RagMsFalseMemoryTransform,
  type RagMsStratum
} from './constants'
import { FALSE_MEMORY_RULES, generateFalseMemoryForPersona } from './false-memory'
import { sha256File, sha256Text, stableStringify } from './hash-util'
import { RAG_STRONG_RERANK_PROMPT, RAG_STRONG_REWRITE_PROMPT } from './prompts'
import { split70_30, seededRng } from './rng'
import { STRATUM_MAPPING, stratumFromQueryType } from './stratum'
import type { FrozenClue, FrozenCorpusItemRef, RagMsManifest } from './types'

function resolveGitHead(repoRoot: string): string {
  try {
    return execSync('git rev-parse HEAD', { cwd: repoRoot, encoding: 'utf8' }).trim()
  } catch {
    return 'unknown'
  }
}

function nearNeighborDistractors(
  query: UserSimQuery,
  corpus: readonly MemoryItem[],
  itemTopics: Record<string, string>
): string[] {
  if (query.distractors.length > 0) return query.distractors.slice(0, 5)
  if (!query.targetId) {
    // 负例：同主题近邻干扰 — 取语料内与 clue token 重叠最多的条目
    const qTokens = new Set(
      query.clue
        .toLowerCase()
        .split(/[^a-z0-9]+/)
        .filter(t => t.length >= 3)
    )
    const scored = corpus
      .map(item => {
        const text = `${item.clues.title ?? ''} ${item.clues.textExcerpt ?? ''}`.toLowerCase()
        let hit = 0
        for (const t of qTokens) if (text.includes(t)) hit += 1
        return { id: item.id, hit }
      })
      .filter(r => r.hit > 0)
      .sort((a, b) => b.hit - a.hit)
    return scored.slice(0, 5).map(r => r.id)
  }
  const topic = itemTopics[query.targetId]
  return corpus
    .filter(i => i.id !== query.targetId && itemTopics[i.id] === topic)
    .slice(0, 5)
    .map(i => i.id)
}

export function buildFrozenDataset(input: { repoRoot: string }): {
  manifest: RagMsManifest
  cluesDev: FrozenClue[]
  cluesHoldout: FrozenClue[]
  falseMemorySamples: Record<RagMsFalseMemoryTransform, FrozenClue[]>
} {
  mkdirSync(RAG_MS_FROZEN_DIR, { recursive: true })
  const corpusFiles: FrozenCorpusItemRef[] = []
  const allClues: FrozenClue[] = []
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
    const problems = validateUserSimDataset(data)
    if (problems.length > 0) {
      throw new Error(`user-sim validate failed ${persona.id}: ${problems.join('; ')}`)
    }

    // 冻结语料：去掉 fake embedding，仅保留原件字段所需 MemoryItem 形状
    const items = data.memoryItems.map(item => ({
      ...item,
      clues: {
        ...item.clues,
        embedding: [],
        embeddingModel: undefined,
        embeddingDim: undefined
      }
    }))
    const corpusPath = resolve(RAG_MS_FROZEN_DIR, `corpus-${persona.id}.json`)
    writeFileSync(corpusPath, `${stableStringify(items)}\n`, 'utf8')
    const sha = sha256File(corpusPath)
    corpusFiles.push({
      personaId: persona.id,
      itemCount: items.length,
      file: `frozen/corpus-${persona.id}.json`,
      sha256: sha
    })

    for (const q of data.groundTruth.queries) {
      const distractors = nearNeighborDistractors(q, items, data.groundTruth.itemTopics)
      allClues.push({
        id: `${persona.id}:${q.id}`,
        personaId: persona.id,
        clue: q.clue,
        targetId: q.targetId,
        stratum: stratumFromQueryType(q.type),
        sourceQueryType: q.type,
        split: 'dev',
        distractors,
        note: q.note
      })
    }

    const positives = data.groundTruth.queries.filter(q => q.targetId && q.type !== 'negative')
    const fm = generateFalseMemoryForPersona({
      personaId: persona.id,
      positives,
      corpus: items,
      itemTopics: data.groundTruth.itemTopics,
      perTransform: 4
    })
    for (const row of fm) {
      fmCounts[row.transform] += 1
      allClues.push({
        id: `${persona.id}:fm-${row.transform}-${row.sourceClueId}`,
        personaId: persona.id,
        clue: row.clue,
        targetId: row.sourceTargetId,
        stratum: 'false-memory',
        sourceQueryType: 'false_memory',
        split: 'dev',
        distractors: [],
        falseMemory: {
          transform: row.transform,
          sourceClueId: `${persona.id}:${row.sourceClueId}`,
          sourceTargetId: row.sourceTargetId
        },
        note: row.note
      })
    }
  }

  // persona × stratum 分层 70/30
  const stratified = new Map<string, FrozenClue[]>()
  for (const clue of allClues) {
    const key = `${clue.personaId}::${clue.stratum}`
    const bucket = stratified.get(key) ?? []
    bucket.push(clue)
    stratified.set(key, bucket)
  }
  const cluesDev: FrozenClue[] = []
  const cluesHoldout: FrozenClue[] = []
  for (const [key, bucket] of stratified) {
    const rng = seededRng(`split:${key}`, RAG_MS_SPLIT_SEED)
    const { dev, holdout } = split70_30(bucket, rng)
    for (const c of dev) cluesDev.push({ ...c, split: 'dev' })
    for (const c of holdout) cluesHoldout.push({ ...c, split: 'holdout' })
  }
  cluesDev.sort((a, b) => a.id.localeCompare(b.id))
  cluesHoldout.sort((a, b) => a.id.localeCompare(b.id))

  const countBy = (rows: FrozenClue[]): Record<RagMsStratum, number> => {
    const out: Record<RagMsStratum, number> = {
      exact: 0,
      'semi-vague': 0,
      'vague-associative': 0,
      'false-memory': 0,
      negative: 0
    }
    for (const r of rows) out[r.stratum] += 1
    return out
  }

  const cluesDevPath = resolve(RAG_MS_FROZEN_DIR, 'clues-dev.json')
  const cluesHoldoutPath = resolve(RAG_MS_FROZEN_DIR, 'clues-holdout.json')
  writeFileSync(cluesDevPath, `${stableStringify(cluesDev)}\n`, 'utf8')
  writeFileSync(cluesHoldoutPath, `${stableStringify(cluesHoldout)}\n`, 'utf8')

  const falseMemorySamples: Record<RagMsFalseMemoryTransform, FrozenClue[]> = {
    author_replace: [],
    source_confuse: [],
    time_shift: [],
    detail_drop: [],
    weak_assoc: []
  }
  for (const t of RAG_MS_FALSE_MEMORY_TRANSFORMS) {
    falseMemorySamples[t] = cluesDev.filter(c => c.falseMemory?.transform === t).slice(0, 2)
  }

  const manifest: RagMsManifest = {
    schemaVersion: 1,
    kind: 'rag-memorysim-e1',
    createdAt: new Date().toISOString(),
    codeHead: resolveGitHead(input.repoRoot),
    corpusSeed: RAG_MS_CORPUS_SEED,
    endIso: RAG_MS_END_ISO,
    splitSeed: RAG_MS_SPLIT_SEED,
    embedModel: RAG_MS_EMBED_MODEL,
    llmModel: RAG_MS_LLM_MODEL,
    llmTemperature: RAG_MS_LLM_TEMPERATURE,
    corpusFiles,
    cluesDevSha256: sha256File(cluesDevPath),
    cluesHoldoutSha256: sha256File(cluesHoldoutPath),
    cluesDevPath: 'frozen/clues-dev.json',
    cluesHoldoutPath: 'frozen/clues-holdout.json',
    stratumCountsDev: countBy(cluesDev),
    stratumCountsHoldout: countBy(cluesHoldout),
    falseMemoryTransformCounts: fmCounts,
    falseMemoryRules: FALSE_MEMORY_RULES,
    stratumMapping: STRATUM_MAPPING,
    armParams: {
      rag_base: {
        retrieval: 'bge-m3 cosine Top-10',
        fields: ['title', 'body', 'url', 'savedAt'],
        abstain: 'calibrate threshold on dev only'
      },
      rag_strong: {
        rewrite: 'LLM Query Rewrite/Expansion',
        retrieval: 'BM25 + Dense RRF Top-30',
        rerank: 'LLM Listwise Rerank Top-5 with abstain',
        fields: ['title', 'body', 'url', 'savedAt']
      },
      yiveno_current: {
        entry: 'HybridRecallBackend.recallWithClue',
        understand: 'hosted understandRecallClue deepseek-flash',
        embed: 'real bge-m3',
        dreamingNotes: 'OFF/OFF'
      },
      yiveno_core: {
        entry: 'fuseHybridMatches + parseRecallClue + real bge-m3',
        diagnosticOnly: true
      }
    },
    prompts: {
      ragStrongRewrite: RAG_STRONG_REWRITE_PROMPT,
      ragStrongRerank: RAG_STRONG_RERANK_PROMPT
    },
    yivenoCurrentAllowedExclusions: [
      'IndexedDB 持久化（内存仓储 stub 注入冻结语料）',
      '鉴权/配额（harness 注入真实 Bearer；配额门控 stub fail-open）',
      '多轮 merge（单轮 clue，无 priorUtterances/accumulated）',
      'framing LLM polish（alias completeRecallFramingNlgWithLlm → 规则回退，不调 LLM）'
    ],
    yivenoCurrentRequiredInPipeline: [
      'Gate A / Gate A+',
      'topic embed 注入（登录态）',
      '候选加载 listForKeywordRecall 语义（内存 scan/inverted 决策树）',
      '噪音拒答',
      '空库门',
      'Dreaming note 加载保持生产双开关 OFF'
    ],
    embedCachePath: 'runs/embed-cache.json',
    embedCacheSha256: null,
    embedCacheCommand: 'cd extension && bun run rag-memorysim:run -- --phase embed-cache',
    ragBaseAbstainCalibration: {
      method: 'pending',
      threshold: null,
      heldOutUnused: true,
      details: null
    },
    notes: [
      `embed cache path absolute hint: ${RAG_MS_EMBED_CACHE_PATH}`,
      'holdout generated only; E1 does not run holdout',
      `cluesDevSha256 preimage length=${cluesDev.length}`,
      `cluesHoldoutSha256 preimage length=${cluesHoldout.length}`
    ]
  }

  const manifestPath = resolve(RAG_MS_FROZEN_DIR, 'manifest.json')
  writeFileSync(manifestPath, `${stableStringify(manifest)}\n`, 'utf8')
  // 二次写入把 manifest 自身哈希笔记；语料/线索已冻结不可再改
  void sha256Text(stableStringify(manifest))

  return { manifest, cluesDev, cluesHoldout, falseMemorySamples }
}
