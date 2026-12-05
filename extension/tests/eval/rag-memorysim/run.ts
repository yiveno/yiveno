/**
 * rag-memorysim E1 主入口：冻结 → embed 冒烟/缓存 → 四臂开发集 → 指标表。
 *
 * 用法（经 scripts/rag-memorysim-run.mjs）：
 *   bun run rag-memorysim:run
 *   bun run rag-memorysim:run -- --phase freeze
 *   bun run rag-memorysim:run -- --phase embed-smoke
 *   bun run rag-memorysim:run -- --phase run-dev
 *   bun run rag-memorysim:run -- --phase all
 */

import { execSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { buildEmbeddingTextFromMemoryItem } from '@/core/memory/build-embedding-text'
import type { MemoryItem } from '@/core/memory/memory-item'

import {
  calibrateRagBaseAbstainThreshold,
  buildRagBaseIndex,
  runRagBaseClue,
  scoreRagBase,
  type DenseDoc
} from './arms/rag-base'
import { buildRagStrongIndex, runRagStrongClue, type RagStrongIndex } from './arms/rag-strong'
import { runYivenoCoreClue } from './arms/yiveno-core'
import { installYivenoCurrentCompleter, runYivenoCurrentClue } from './arms/yiveno-current'
import { loadLocalEnvFiles, resolveAccessToken, resolveApiBase } from './auth-env'
import { buildFrozenDataset } from './build-frozen'
import { RAG_MS_FROZEN_DIR, RAG_MS_NOW_MS, RAG_MS_RUNS_DIR, type RagMsArmId } from './constants'
import { createEmbedClient, smokeEmbed } from './embed-client'
import { sha256File, stableStringify } from './hash-util'
import { createLlmClient } from './llm-client'
import { buildArmMetricsReport } from './metrics-agg'
import { patchEvalAccessToken, setEvalRuntime } from './stubs/eval-runtime'
import {
  buildRagStrongFrozenConfig,
  isInsufficientBalanceError,
  RAG_STRONG_CONFIG_ID
} from './strong-config'
import type { ArmClueOutput, FrozenClue, RagMsManifest } from './types'

const scriptDir = dirname(fileURLToPath(import.meta.url))
// …/extension/tests/eval/rag-memorysim → extension / repo
const extensionRoot = resolve(scriptDir, '../../..')
const repoRoot = resolve(extensionRoot, '..')

function parseArgs(argv: string[]): {
  phase: 'freeze' | 'embed-smoke' | 'embed-cache' | 'run-dev' | 'all' | 'handcheck'
  persona?: string
  limit?: number
  resume?: string
} {
  const args = argv.slice(2)
  let phase: 'freeze' | 'embed-smoke' | 'embed-cache' | 'run-dev' | 'all' | 'handcheck' = 'all'
  let persona: string | undefined
  let limit: number | undefined
  let resume: string | undefined
  for (let i = 0; i < args.length; i += 1) {
    const a = args[i]!
    if (a === '--phase') phase = args[++i] as typeof phase
    else if (a.startsWith('--phase=')) phase = a.slice('--phase='.length) as typeof phase
    else if (a === '--persona') persona = args[++i]
    else if (a.startsWith('--persona=')) persona = a.slice('--persona='.length)
    else if (a === '--limit') limit = Number(args[++i])
    else if (a.startsWith('--limit=')) limit = Number(a.slice('--limit='.length))
    else if (a === '--resume') resume = args[++i]
    else if (a.startsWith('--resume=')) resume = a.slice('--resume='.length)
  }
  const out: {
    phase: typeof phase
    persona?: string
    limit?: number
    resume?: string
  } = { phase }
  if (persona !== undefined) out.persona = persona
  if (limit !== undefined) out.limit = limit
  if (resume !== undefined) out.resume = resume
  return out
}

/**
 * 冻结 Date.now / 无参 new Date 到 user-sim endIso，避免相对时间漂移。
 * 延迟测量应优先 performance.now()。
 */
function freezeClock(): void {
  const fixed = RAG_MS_NOW_MS
  const OriginalDate = Date
  const frozenNow = (): number => fixed
  class FrozenDate extends OriginalDate {
    constructor(value?: number | string | Date)
    constructor(
      year: number,
      monthIndex: number,
      date?: number,
      hours?: number,
      minutes?: number,
      seconds?: number,
      ms?: number
    )
    constructor(...args: unknown[]) {
      if (args.length === 0) {
        super(fixed)
      } else if (args.length === 1) {
        super(args[0] as number | string | Date)
      } else {
        super(
          args[0] as number,
          args[1] as number,
          args[2] as number | undefined,
          args[3] as number | undefined,
          args[4] as number | undefined,
          args[5] as number | undefined,
          args[6] as number | undefined
        )
      }
    }
    static override now(): number {
      return frozenNow()
    }
  }
  ;(globalThis as { Date: DateConstructor }).Date = FrozenDate as unknown as DateConstructor
}

function loadArmJsonl(path: string): Map<string, ArmClueOutput> {
  const map = new Map<string, ArmClueOutput>()
  if (!existsSync(path)) return map
  for (const line of readFileSync(path, 'utf8').split('\n')) {
    const trimmed = line.trim()
    if (!trimmed) continue
    const row = JSON.parse(trimmed) as ArmClueOutput
    map.set(row.clueId, row)
  }
  return map
}

function writeArmJsonl(path: string, rows: ArmClueOutput[]): void {
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, `${rows.map(r => JSON.stringify(r)).join('\n')}\n`, 'utf8')
}

/**
 * 可复用的臂输出：无 error；墙钟 latencyMs>0；Strong 还须匹配当前冻结 configId。
 * E1b：作废 pre-E1b 的 invalid 零延迟行与旧 Strong 配置行。
 */
function isReusableArmRow(row: ArmClueOutput | undefined, arm: RagMsArmId): row is ArmClueOutput {
  if (row == null) return false
  if (row.error != null && row.error !== '') return false
  if (!(typeof row.latencyMs === 'number' && row.latencyMs > 0)) return false
  if (arm === 'rag_strong') {
    return row.strongConfigId === RAG_STRONG_CONFIG_ID
  }
  return true
}

/** 按臂标注延迟列是否全部为实测墙钟（hrtime）。 */
function latencyValidityForArm(rows: readonly ArmClueOutput[]): string {
  if (rows.length === 0) return 'empty'
  const invalid = rows.filter(r => !(typeof r.latencyMs === 'number' && r.latencyMs > 0)).length
  if (invalid === 0) return 'valid_wall_clock_hrtime'
  return `invalid_zero_or_missing_latency_rows:${invalid}`
}

/** Strong 失败面（含 llm_empty / JSON 解析；计入指标，不剔除）。 */
function summarizeStrongFailures(rows: readonly ArmClueOutput[]): {
  n: number
  ok: number
  insufficientBalance: number
  llmEmpty: number
  jsonParse: number
  llmJsonMissing: number
  otherError: number
  errorRate: number
} {
  let ok = 0
  let insufficientBalance = 0
  let llmEmpty = 0
  let jsonParse = 0
  let llmJsonMissing = 0
  let otherError = 0
  for (const row of rows) {
    const err = row.error
    if (err == null || err === '') {
      ok += 1
      continue
    }
    if (/insufficient_balance/i.test(err)) insufficientBalance += 1
    else if (err === 'llm_empty_response') llmEmpty += 1
    else if (/JSON Parse error/i.test(err)) jsonParse += 1
    else if (err === 'llm_json_missing') llmJsonMissing += 1
    else otherError += 1
  }
  const n = rows.length
  return {
    n,
    ok,
    insufficientBalance,
    llmEmpty,
    jsonParse,
    llmJsonMissing,
    otherError,
    errorRate: n === 0 ? 0 : (n - ok) / n
  }
}

function loadManifest(): RagMsManifest {
  const path = resolve(RAG_MS_FROZEN_DIR, 'manifest.json')
  if (!existsSync(path)) throw new Error('manifest_missing: run --phase freeze first')
  return JSON.parse(readFileSync(path, 'utf8')) as RagMsManifest
}

function saveManifest(manifest: RagMsManifest): void {
  writeFileSync(
    resolve(RAG_MS_FROZEN_DIR, 'manifest.json'),
    `${stableStringify(manifest)}\n`,
    'utf8'
  )
}

function loadCluesDev(): FrozenClue[] {
  return JSON.parse(
    readFileSync(resolve(RAG_MS_FROZEN_DIR, 'clues-dev.json'), 'utf8')
  ) as FrozenClue[]
}

function loadCorpus(personaId: string): MemoryItem[] {
  const path = resolve(RAG_MS_FROZEN_DIR, `corpus-${personaId}.json`)
  return JSON.parse(readFileSync(path, 'utf8')) as MemoryItem[]
}

/** 墙钟戳记（不受评测时钟冻结影响）。 */
function stampFromMs(ms: number): string {
  const d = new Date(ms)
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getUTCFullYear()}-${p(d.getUTCMonth() + 1)}-${p(d.getUTCDate())}_${p(d.getUTCHours())}-${p(d.getUTCMinutes())}-${p(d.getUTCSeconds())}`
}

async function withRealEmbeddings(
  items: MemoryItem[],
  embedTexts: (texts: readonly string[]) => Promise<number[][]>
): Promise<MemoryItem[]> {
  const texts = items.map(buildEmbeddingTextFromMemoryItem)
  const vectors = await embedTexts(texts)
  return items.map((item, i) => ({
    ...item,
    clues: {
      ...item.clues,
      embedding: vectors[i]!,
      embeddingModel: '@cf/baai/bge-m3',
      embeddingDim: vectors[i]!.length
    }
  }))
}

async function phaseFreeze(): Promise<void> {
  console.log('[rag-memorysim] freeze corpus+clues…')
  const { manifest, cluesDev, cluesHoldout, falseMemorySamples } = buildFrozenDataset({ repoRoot })
  console.log(
    JSON.stringify(
      {
        head: manifest.codeHead,
        cluesDev: cluesDev.length,
        cluesHoldout: cluesHoldout.length,
        stratumCountsDev: manifest.stratumCountsDev,
        stratumCountsHoldout: manifest.stratumCountsHoldout,
        falseMemoryTransformCounts: manifest.falseMemoryTransformCounts,
        cluesDevSha256: manifest.cluesDevSha256,
        cluesHoldoutSha256: manifest.cluesHoldoutSha256,
        corpusFiles: manifest.corpusFiles.length
      },
      null,
      2
    )
  )
  console.log('[rag-memorysim] false-memory samples (2/transform):')
  for (const [transform, rows] of Object.entries(falseMemorySamples)) {
    console.log(
      `  ${transform} n_dev=${manifest.falseMemoryTransformCounts[transform as keyof typeof manifest.falseMemoryTransformCounts]}`
    )
    for (const row of rows) {
      console.log(`    - ${row.id}: ${row.clue}`)
    }
  }
  void cluesHoldout
}

async function phaseEmbedSmoke(): Promise<{ model: string; dim: number }> {
  loadLocalEnvFiles(repoRoot, extensionRoot)
  const apiBase = resolveApiBase()
  const token = await resolveAccessToken(apiBase)
  const result = await smokeEmbed(apiBase, token)
  console.log('[rag-memorysim] embed smoke', result)
  if (result.model !== '@cf/baai/bge-m3' || result.dim !== 1024) {
    throw new Error(`embed_smoke_unexpected:${JSON.stringify(result)}`)
  }
  return result
}

async function phaseRunDev(options: {
  persona?: string
  limit?: number
  resume?: string
}): Promise<void> {
  const wallStartedMs = Date.now()
  loadLocalEnvFiles(repoRoot, extensionRoot)
  const apiBase = resolveApiBase()
  let token = await resolveAccessToken(apiBase)
  const embedRef: { current: ReturnType<typeof createEmbedClient> | null } = {
    current: null
  }
  const refreshAccessToken = async (): Promise<string> => {
    console.log('[rag-memorysim] refreshing access token…')
    token = await resolveAccessToken(apiBase)
    embedRef.current?.setAccessToken(token)
    patchEvalAccessToken(token)
    return token
  }
  const embed = createEmbedClient({
    apiBase,
    accessToken: token,
    refreshAccessToken
  })
  embedRef.current = embed
  const llm = createLlmClient({ apiBase, accessToken: token })
  setEvalRuntime({
    accessToken: token,
    apiBase,
    embedTexts: texts => embed.embedTexts(texts)
  })
  installYivenoCurrentCompleter()

  const smoke = await smokeEmbed(apiBase, token)
  console.log('[rag-memorysim] embed smoke ok', smoke)

  let clues = loadCluesDev()
  if (options.persona) {
    clues = clues.filter(c => c.personaId === options.persona)
  }
  if (options.limit && options.limit > 0) {
    clues = clues.slice(0, options.limit)
  }

  const personas = [...new Set(clues.map(c => c.personaId))]
  mkdirSync(RAG_MS_RUNS_DIR, { recursive: true })
  const runId = options.resume?.trim() || `run-${stampFromMs(wallStartedMs)}`
  const outDir = resolve(RAG_MS_RUNS_DIR, runId)
  mkdirSync(outDir, { recursive: true })

  const priorByArm: Record<RagMsArmId, Map<string, ArmClueOutput>> = {
    rag_base: loadArmJsonl(resolve(outDir, 'rag_base.jsonl')),
    rag_strong: loadArmJsonl(resolve(outDir, 'rag_strong.jsonl')),
    yiveno_current: loadArmJsonl(resolve(outDir, 'yiveno_current.jsonl')),
    yiveno_core: loadArmJsonl(resolve(outDir, 'yiveno_core.jsonl'))
  }
  if (options.resume) {
    console.log(
      `[rag-memorysim] resume ${runId} prior=` +
        `base:${priorByArm.rag_base.size} strong:${priorByArm.rag_strong.size} ` +
        `core:${priorByArm.yiveno_core.size} current:${priorByArm.yiveno_current.size}`
    )
  }

  // 鉴权/冒烟完成后再冻结评测时钟，避免 mint/stamp 被钉死
  freezeClock()

  const outputsByArm: Record<RagMsArmId, ArmClueOutput[]> = {
    rag_base: [],
    rag_strong: [],
    yiveno_current: [],
    yiveno_core: []
  }

  // —— RAG-Base 校准：先嵌入各 persona 语料，收集开发集 top1 ——
  const ragBaseDocsByPersona = new Map<string, DenseDoc[]>()
  const ragStrongByPersona = new Map<string, RagStrongIndex>()
  const yivenoCorpusByPersona = new Map<string, MemoryItem[]>()
  const queryEmbedCache = new Map<string, number[]>()

  for (const personaId of personas) {
    console.log(`[rag-memorysim] index persona=${personaId}`)
    const raw = loadCorpus(personaId)
    const ragDocs = await buildRagBaseIndex(raw, texts => embed.embedTexts(texts))
    ragBaseDocsByPersona.set(personaId, ragDocs)
    // Strong 与 Base 共用同一原件拼块向量，避免重复 embed
    ragStrongByPersona.set(
      personaId,
      await buildRagStrongIndex(raw, async texts => {
        // texts 顺序与 ragDocs 一致时直接复用
        if (texts.length === ragDocs.length && texts.every((t, i) => t === ragDocs[i]!.text)) {
          return ragDocs.map(d => d.embedding)
        }
        return embed.embedTexts(texts)
      })
    )
    yivenoCorpusByPersona.set(
      personaId,
      await withRealEmbeddings(raw, texts => embed.embedTexts(texts))
    )
  }

  // 校准 RAG-Base 阈值（仅开发集）
  const posTop1: number[] = []
  const negTop1: number[] = []
  for (const clue of clues) {
    const docs = ragBaseDocsByPersona.get(clue.personaId)!
    let qVec = queryEmbedCache.get(clue.clue)
    if (!qVec) {
      ;[qVec] = await embed.embedTexts([clue.clue])
      queryEmbedCache.set(clue.clue, qVec!)
    }
    const ranked = scoreRagBase(qVec!, docs, 1)
    const top = ranked[0]?.score ?? 0
    if (clue.stratum === 'negative') negTop1.push(top)
    else if (clue.stratum !== 'false-memory') posTop1.push(top)
  }
  const calibration = calibrateRagBaseAbstainThreshold({
    positivesTop1: posTop1,
    negativesTop1: negTop1
  })
  console.log('[rag-memorysim] rag_base abstain calibration', calibration)

  const manifest = loadManifest()
  manifest.ragBaseAbstainCalibration = {
    method: calibration.method,
    threshold: calibration.threshold,
    heldOutUnused: true,
    details: calibration.details
  }
  const strongFrozen = buildRagStrongFrozenConfig()
  manifest.armParams = {
    ...manifest.armParams,
    rag_strong: {
      ...strongFrozen,
      note: 'E1b-02 冻结 e1b-strong-v2：JSON 模式 + empty/parse 同 prompt≤2 重试 + 截断容错；旧 config 行一律作废'
    }
  }
  manifest.prompts = {
    ragStrongRewrite: strongFrozen.prompts.rewrite,
    ragStrongRerank: strongFrozen.prompts.rerank
  }
  if (!manifest.notes.some(n => n.includes('e1b-strong-v2'))) {
    manifest.notes.push(
      `E1b Strong configId=${RAG_STRONG_CONFIG_ID} promptsSha256=${strongFrozen.promptsSha256} maxTokens=${strongFrozen.maxTokens} response_format=json_object；insufficient_balance 立即停跑`
    )
  }
  const cacheSha = embed.flushCache()
  manifest.embedCacheSha256 = cacheSha
  saveManifest(manifest)
  console.log(
    `[rag-memorysim] E1b strong config frozen id=${RAG_STRONG_CONFIG_ID} promptsSha=${strongFrozen.promptsSha256.slice(0, 12)}…`
  )

  // —— 逐线索四臂（Strong 仅复用 configId 匹配行；余额不足整次中止） ——
  let i = 0
  let reused = 0
  let reran = 0
  try {
    for (const clue of clues) {
      i += 1
      if (i % 25 === 0 || i === 1) {
        console.log(`[rag-memorysim] clue ${i}/${clues.length} ${clue.id}`)
      }
      const docs = ragBaseDocsByPersona.get(clue.personaId)!
      const strong = ragStrongByPersona.get(clue.personaId)!
      const yCorpus = yivenoCorpusByPersona.get(clue.personaId)!

      const needBase = !isReusableArmRow(priorByArm.rag_base.get(clue.id), 'rag_base')
      const needStrong = !isReusableArmRow(priorByArm.rag_strong.get(clue.id), 'rag_strong')
      const needCore = !isReusableArmRow(priorByArm.yiveno_core.get(clue.id), 'yiveno_core')
      const needCurrent = !isReusableArmRow(
        priorByArm.yiveno_current.get(clue.id),
        'yiveno_current'
      )

      let qVec = queryEmbedCache.get(clue.clue)
      if ((needBase || needCore || needStrong) && !qVec) {
        ;[qVec] = await embed.embedTexts([clue.clue])
        queryEmbedCache.set(clue.clue, qVec!)
      }

      if (needBase) {
        const baseOut = await runRagBaseClue({
          clue,
          docs,
          queryEmbedding: qVec!,
          abstainThreshold: calibration.threshold
        })
        outputsByArm.rag_base.push(baseOut)
        reran += 1
      } else {
        outputsByArm.rag_base.push(priorByArm.rag_base.get(clue.id)!)
        reused += 1
      }

      if (needStrong) {
        const strongOut = await runRagStrongClue({
          clue,
          index: strong,
          embedTexts: texts => embed.embedTexts(texts),
          completeJson: (messages, taskKind) => llm.completeJson(messages, taskKind)
        })
        outputsByArm.rag_strong.push(strongOut)
        reran += 1
      } else {
        outputsByArm.rag_strong.push(priorByArm.rag_strong.get(clue.id)!)
        reused += 1
      }

      if (needCore) {
        const coreOut = await runYivenoCoreClue({
          clue,
          corpus: yCorpus,
          queryVector: qVec!
        })
        outputsByArm.yiveno_core.push(coreOut)
        reran += 1
      } else {
        outputsByArm.yiveno_core.push(priorByArm.yiveno_core.get(clue.id)!)
        reused += 1
      }

      if (needCurrent) {
        const currentOut = await runYivenoCurrentClue({ clue, corpus: yCorpus })
        outputsByArm.yiveno_current.push(currentOut)
        reran += 1
      } else {
        outputsByArm.yiveno_current.push(priorByArm.yiveno_current.get(clue.id)!)
        reused += 1
      }

      // 每 25 条落盘：已处理 + 可复用 prior 尾（Strong 不含旧配置行）
      if (i % 25 === 0 || i === clues.length) {
        const doneIds = new Set(outputsByArm.rag_base.map(r => r.clueId))
        const mergeArm = (arm: RagMsArmId): ArmClueOutput[] => {
          const tail: ArmClueOutput[] = []
          for (const c of clues) {
            if (doneIds.has(c.id)) continue
            const prior = priorByArm[arm].get(c.id)
            if (isReusableArmRow(prior, arm)) tail.push(prior)
          }
          return [...outputsByArm[arm], ...tail]
        }
        writeArmJsonl(resolve(outDir, 'rag_base.jsonl'), mergeArm('rag_base'))
        writeArmJsonl(resolve(outDir, 'rag_strong.jsonl'), mergeArm('rag_strong'))
        writeArmJsonl(resolve(outDir, 'yiveno_core.jsonl'), mergeArm('yiveno_core'))
        writeArmJsonl(resolve(outDir, 'yiveno_current.jsonl'), mergeArm('yiveno_current'))
      }
    }
  } catch (error) {
    if (isInsufficientBalanceError(error)) {
      console.error(
        `[rag-memorysim] E1-07 STOP insufficient_balance at clue ${i}/${clues.length}; 禁止重试循环`
      )
      writeArmJsonl(resolve(outDir, 'rag_base.jsonl'), outputsByArm.rag_base)
      writeArmJsonl(resolve(outDir, 'rag_strong.jsonl'), outputsByArm.rag_strong)
      writeArmJsonl(resolve(outDir, 'yiveno_core.jsonl'), outputsByArm.yiveno_core)
      writeArmJsonl(resolve(outDir, 'yiveno_current.jsonl'), outputsByArm.yiveno_current)
      throw error
    }
    throw error
  }
  console.log(`[rag-memorysim] arm-rows reused=${reused} reran=${reran}`)

  llm.flushCache()
  const finalCacheSha = embed.flushCache()
  manifest.embedCacheSha256 = finalCacheSha
  saveManifest(manifest)

  writeArmJsonl(resolve(outDir, 'rag_base.jsonl'), outputsByArm.rag_base)
  writeArmJsonl(resolve(outDir, 'rag_strong.jsonl'), outputsByArm.rag_strong)
  writeArmJsonl(resolve(outDir, 'yiveno_core.jsonl'), outputsByArm.yiveno_core)
  writeArmJsonl(resolve(outDir, 'yiveno_current.jsonl'), outputsByArm.yiveno_current)

  const metrics = {
    rag_base: buildArmMetricsReport('rag_base', clues, outputsByArm.rag_base),
    rag_strong: buildArmMetricsReport('rag_strong', clues, outputsByArm.rag_strong),
    yiveno_current: buildArmMetricsReport('yiveno_current', clues, outputsByArm.yiveno_current),
    yiveno_core: buildArmMetricsReport('yiveno_core', clues, outputsByArm.yiveno_core)
  }
  const strongFailure = summarizeStrongFailures(outputsByArm.rag_strong)
  const head = execSync('git rev-parse HEAD', { cwd: repoRoot, encoding: 'utf8' }).trim()
  const report = {
    schemaVersion: 1,
    kind: 'rag-memorysim-e1-dev',
    head,
    runId,
    clueCount: clues.length,
    personas,
    abstainThreshold: calibration.threshold,
    strongConfigId: RAG_STRONG_CONFIG_ID,
    strongFailureSurface: strongFailure,
    latencyClock: 'process.hrtime.bigint_ms',
    latencyValidity: {
      rag_base: latencyValidityForArm(outputsByArm.rag_base),
      rag_strong: latencyValidityForArm(outputsByArm.rag_strong),
      yiveno_current: latencyValidityForArm(outputsByArm.yiveno_current),
      yiveno_core: latencyValidityForArm(outputsByArm.yiveno_core)
    },
    embed: { model: embed.state.model, dim: embed.state.dim, cacheSha: finalCacheSha },
    llm: {
      model: llm.state.model,
      temperature: llm.state.temperature,
      networkCalls: llm.state.networkCalls,
      cacheHits: llm.state.cacheHits,
      cacheMisses: llm.state.cacheMisses
    },
    metrics,
    manifestSha256: sha256File(resolve(RAG_MS_FROZEN_DIR, 'manifest.json')),
    holdoutNotRun: true
  }
  writeFileSync(resolve(outDir, 'metrics.json'), `${stableStringify(report)}\n`, 'utf8')
  writeFileSync(
    resolve(RAG_MS_RUNS_DIR, 'latest-metrics.json'),
    `${stableStringify(report)}\n`,
    'utf8'
  )
  console.log('[rag-memorysim] metrics summary')
  for (const arm of Object.keys(metrics) as RagMsArmId[]) {
    const m = metrics[arm].micro
    console.log(
      `  ${arm}: R@1=${fmt(m.recallAt1)} R@5=${fmt(m.recallAt5)} MRR=${fmt(m.mrr)} nDCG@5=${fmt(m.ndcgAt5)} negFH=${fmt(m.negativeFalseHitRate)} negAbs=${fmt(m.negativeAbstainRate)} posFalseAbs=${fmt(m.positiveFalseAbstainRate)} fmRescue=${fmt(m.falseMemoryRescueRate)} medLat=${fmt(m.medianLatencyMs)} meanLlm=${fmt(m.meanLlmCalls)}`
    )
  }
  console.log(`[rag-memorysim] wrote ${outDir}`)
}

function fmt(v: number | null | undefined): string {
  if (v == null || Number.isNaN(v)) return 'na'
  return Number.isInteger(v) ? String(v) : v.toFixed(3)
}

/** 按 stratum 各抽 1 条正例，手算 R@5 对账（避免只抽到 false-memory 前缀）。 */
async function phaseHandcheck(): Promise<void> {
  const metricsPath = resolve(RAG_MS_RUNS_DIR, 'latest-metrics.json')
  if (!existsSync(metricsPath)) throw new Error('latest-metrics missing')
  const latest = JSON.parse(readFileSync(metricsPath, 'utf8')) as { runId: string }
  const jsonl = resolve(RAG_MS_RUNS_DIR, latest.runId, 'rag_base.jsonl')
  const clues = loadCluesDev()
  const byId = new Map(clues.map(c => [c.id, c]))
  const lines = readFileSync(jsonl, 'utf8')
    .trim()
    .split('\n')
    .map(l => JSON.parse(l) as ArmClueOutput)
  const strataOrder = [
    'exact',
    'semi-vague',
    'vague-associative',
    'false-memory',
    'negative'
  ] as const
  const sample: ArmClueOutput[] = []
  for (const stratum of strataOrder) {
    const hit = lines.find(o => {
      const c = byId.get(o.clueId)
      if (!c || c.stratum !== stratum) return false
      if (stratum === 'negative') return true
      return Boolean(c.targetId || c.falseMemory?.sourceTargetId)
    })
    if (hit) sample.push(hit)
  }
  console.log('[rag-memorysim] handcheck R@5 (rag_base)')
  for (const out of sample) {
    const clue = byId.get(out.clueId)!
    const ids = out.abstain ? [] : out.ranked.map(r => r.id)
    const gold =
      clue.stratum === 'false-memory'
        ? (clue.falseMemory?.sourceTargetId ?? clue.targetId)
        : clue.targetId
    const hit = gold != null && ids.slice(0, 5).includes(gold)
    const rank = gold ? ids.indexOf(gold) + 1 : 0
    const expected =
      clue.stratum === 'negative'
        ? 'no_hit_in_top5'
        : gold != null
          ? 'gold_in_top5_or_rescue'
          : 'n/a'
    console.log(
      JSON.stringify({
        clueId: out.clueId,
        stratum: clue.stratum,
        goldId: gold,
        top5: ids.slice(0, 5),
        hand_R_at_5: clue.stratum === 'negative' ? (ids.length === 0 || !hit ? 1 : 0) : hit ? 1 : 0,
        hand_rank: rank > 0 ? rank : null,
        program_abstain: out.abstain,
        expected
      })
    )
  }
}

export async function runRagMemorysimCli(): Promise<void> {
  const parsed = parseArgs(process.argv)
  const { phase } = parsed
  const runOpts: { persona?: string; limit?: number; resume?: string } = {}
  if (parsed.persona !== undefined) runOpts.persona = parsed.persona
  if (parsed.limit !== undefined) runOpts.limit = parsed.limit
  if (parsed.resume !== undefined) runOpts.resume = parsed.resume
  if (phase === 'freeze') {
    await phaseFreeze()
    return
  }
  if (phase === 'embed-smoke') {
    await phaseEmbedSmoke()
    return
  }
  if (phase === 'embed-cache') {
    await phaseEmbedSmoke()
    loadLocalEnvFiles(repoRoot, extensionRoot)
    const apiBase = resolveApiBase()
    const token = await resolveAccessToken(apiBase)
    const embed = createEmbedClient({ apiBase, accessToken: token })
    // 预热：全 persona 语料 RAG 文档文本
    const files = loadManifest().corpusFiles
    for (const f of files) {
      const items = loadCorpus(f.personaId)
      const { ragDocumentText } = await import('./document-text')
      await embed.embedTexts(items.map(ragDocumentText))
      console.log(`[rag-memorysim] embed-cache warmed ${f.personaId} items=${items.length}`)
    }
    const sha = embed.flushCache()
    const manifest = loadManifest()
    manifest.embedCacheSha256 = sha
    saveManifest(manifest)
    console.log('[rag-memorysim] embed-cache sha256', sha)
    return
  }
  if (phase === 'handcheck') {
    await phaseHandcheck()
    return
  }
  if (phase === 'run-dev') {
    await phaseRunDev(runOpts)
    return
  }
  // all
  await phaseFreeze()
  await phaseEmbedSmoke()
  await phaseRunDev(runOpts)
  await phaseHandcheck()
}
