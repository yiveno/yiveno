/**
 * rag-memorysim E1/E2 主入口：冻结 → embed → 离线派生 → 六臂开发集 → 指标表。
 *
 * 用法（经 scripts/rag-memorysim-run.mjs）：
 *   bun run rag-memorysim:run -- --phase run-dev --arms rag_strong
 *   bun run rag-memorysim:run -- --phase derive
 *   bun run rag-memorysim:run -- --phase run-dev --arms yiveno_dreaming_sem,yiveno_memory_sim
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
import { runYivenoDreamingSemClue } from './arms/yiveno-dreaming-sem'
import { runYivenoMemorySimClue } from './arms/yiveno-memory-sim'
import { loadLocalEnvFiles, resolveAccessToken, resolveApiBase } from './auth-env'
import { buildFrozenDataset } from './build-frozen'
import {
  RAG_MS_ARMS,
  RAG_MS_FROZEN_DIR,
  RAG_MS_NOW_MS,
  RAG_MS_ROOT,
  RAG_MS_RUNS_DIR,
  type RagMsArmId
} from './constants'
import { createEmbedClient, smokeEmbed } from './embed-client'
import { harnessIntegrityPayload } from './harness-integrity'
import { sha256File, stableStringify } from './hash-util'
import { createLlmClient } from './llm-client'
import { buildArmMetricsReport } from './metrics-agg'
import {
  corpusShaFromFiles,
  ensureDerivedMemoryAnchors,
  ensureDerivedPropositions,
  memoryAnchorsToNotes,
  propositionsToNotes,
  type DerivedMemoryAnchorsFile,
  type DerivedPropositionsFile
} from './offline-derive'
import { patchEvalAccessToken, setEvalRuntime } from './stubs/eval-runtime'
import {
  buildRagStrongFrozenConfig,
  isInsufficientBalanceError,
  RAG_STRONG_CONFIG_ID
} from './strong-config'
import type { ArmClueOutput, FrozenClue, RagMsManifest } from './types'

const scriptDir = dirname(fileURLToPath(import.meta.url))
const extensionRoot = resolve(scriptDir, '../../..')
const repoRoot = resolve(extensionRoot, '..')

type Phase = 'freeze' | 'embed-smoke' | 'embed-cache' | 'derive' | 'run-dev' | 'all' | 'handcheck'

function parseArgs(argv: string[]): {
  phase: Phase
  persona?: string
  limit?: number
  resume?: string
  arms?: RagMsArmId[]
} {
  const args = argv.slice(2)
  let phase: Phase = 'all'
  let persona: string | undefined
  let limit: number | undefined
  let resume: string | undefined
  let arms: RagMsArmId[] | undefined
  for (let i = 0; i < args.length; i += 1) {
    const a = args[i]!
    if (a === '--phase') phase = args[++i] as Phase
    else if (a.startsWith('--phase=')) phase = a.slice('--phase='.length) as Phase
    else if (a === '--persona') persona = args[++i]
    else if (a.startsWith('--persona=')) persona = a.slice('--persona='.length)
    else if (a === '--limit') limit = Number(args[++i])
    else if (a.startsWith('--limit=')) limit = Number(a.slice('--limit='.length))
    else if (a === '--resume') resume = args[++i]
    else if (a.startsWith('--resume=')) resume = a.slice('--resume='.length)
    else if (a === '--arms') arms = parseArms(args[++i]!)
    else if (a.startsWith('--arms=')) arms = parseArms(a.slice('--arms='.length))
  }
  const out: {
    phase: Phase
    persona?: string
    limit?: number
    resume?: string
    arms?: RagMsArmId[]
  } = { phase }
  if (persona !== undefined) out.persona = persona
  if (limit !== undefined) out.limit = limit
  if (resume !== undefined) out.resume = resume
  if (arms !== undefined) out.arms = arms
  return out
}

function parseArms(raw: string): RagMsArmId[] {
  const wanted = raw
    .split(',')
    .map(s => s.trim())
    .filter(Boolean)
  const out: RagMsArmId[] = []
  for (const id of wanted) {
    if (!(RAG_MS_ARMS as readonly string[]).includes(id)) {
      throw new Error(`unknown_arm:${id}`)
    }
    out.push(id as RagMsArmId)
  }
  return out.length > 0 ? out : [...RAG_MS_ARMS]
}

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

function emptyArmMaps(): Record<RagMsArmId, Map<string, ArmClueOutput>> {
  return {
    rag_base: new Map(),
    rag_strong: new Map(),
    yiveno_current: new Map(),
    yiveno_core: new Map(),
    yiveno_dreaming_sem: new Map(),
    yiveno_memory_sim: new Map()
  }
}

function emptyArmLists(): Record<RagMsArmId, ArmClueOutput[]> {
  return {
    rag_base: [],
    rag_strong: [],
    yiveno_current: [],
    yiveno_core: [],
    yiveno_dreaming_sem: [],
    yiveno_memory_sim: []
  }
}

/**
 * 可复用行：无 error；墙钟>0；Strong 须 e2-strong-v3；
 * E2 Stage0.4 起 Current 须 understandSource；base/core/strong 须带 cacheHit 字段。
 */
function isReusableArmRow(row: ArmClueOutput | undefined, arm: RagMsArmId): row is ArmClueOutput {
  if (row == null) return false
  if (row.error != null && row.error !== '') return false
  if (!(typeof row.latencyMs === 'number' && row.latencyMs > 0)) return false
  if (arm === 'rag_strong') {
    if (row.strongConfigId !== RAG_STRONG_CONFIG_ID) return false
  }
  if (arm === 'yiveno_current' || arm === 'yiveno_dreaming_sem' || arm === 'yiveno_memory_sim') {
    if (typeof row.understandSource !== 'string') return false
  }
  if (row.cacheHit === undefined) return false
  return true
}

function latencyValidityForArm(rows: readonly ArmClueOutput[]): string {
  if (rows.length === 0) return 'empty'
  const invalid = rows.filter(r => !(typeof r.latencyMs === 'number' && r.latencyMs > 0)).length
  if (invalid === 0) return 'valid_wall_clock_hrtime'
  return `invalid_zero_or_missing_latency_rows:${invalid}`
}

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
    else if (err === 'llm_json_missing' || /llm_rerank_abstain_missing/i.test(err))
      llmJsonMissing += 1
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

function patchManifestIntegrity(manifest: RagMsManifest, finalHead: string): void {
  const integrity = harnessIntegrityPayload({ repoRoot, finalHead })
  manifest.harnessContentSha256 = integrity.harnessContentSha256
  manifest.finalHead = integrity.finalHead
  manifest.recallProdUnchanged = integrity.recallProdUnchanged
  if (!manifest.notes.some(n => n.includes('e2-strong-v3'))) {
    manifest.notes.push(
      `E2 Strong configId=${RAG_STRONG_CONFIG_ID}；Stage0 审计修复（must_terms/池白名单/abstain 必填/冷查询口径/errorCount）`
    )
  }
  if (!manifest.notes.some(n => n.includes('harnessContentSha256'))) {
    manifest.notes.push(
      `E2 Stage0.5 harnessContentSha256=${integrity.harnessContentSha256.slice(0, 16)}… finalHead=${finalHead.slice(0, 12)} recallProdUnchanged=${integrity.recallProdUnchanged.unchanged}`
    )
  }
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

async function phaseDerive(): Promise<void> {
  loadLocalEnvFiles(repoRoot, extensionRoot)
  const apiBase = resolveApiBase()
  const token = await resolveAccessToken(apiBase)
  const embed = createEmbedClient({ apiBase, accessToken: token })
  const llm = createLlmClient({ apiBase, accessToken: token })
  const manifest = loadManifest()
  // manifest.corpusFiles[].file 相对 harness 根（如 frozen/corpus-….json）
  const corpusPaths = manifest.corpusFiles.map(f => resolve(RAG_MS_ROOT, f.file))
  const corpusSha256 = corpusShaFromFiles(corpusPaths)
  const personas = manifest.corpusFiles.map(f => {
    const items = loadCorpus(f.personaId)
    const ownerId = items[0]?.ownerId
    if (!ownerId) throw new Error(`empty_corpus:${f.personaId}`)
    return {
      personaId: f.personaId,
      ownerId,
      items,
      corpusPath: resolve(RAG_MS_ROOT, f.file)
    }
  })
  await ensureDerivedPropositions({
    apiBase,
    accessToken: token,
    corpusSha256,
    personas,
    embedTexts: texts => embed.embedTexts(texts)
  })
  await ensureDerivedMemoryAnchors({
    corpusSha256,
    personas,
    completeJson: (messages, taskKind) => llm.completeJson(messages, taskKind),
    embedTexts: texts => embed.embedTexts(texts)
  })
  embed.flushCache()
  llm.flushCache()
  const head = execSync('git rev-parse HEAD', { cwd: repoRoot, encoding: 'utf8' }).trim()
  patchManifestIntegrity(manifest, head)
  manifest.e2ArmDeclarations = {
    yiveno_dreaming_sem: {
      semanticReuseEnabledInEval: true,
      preferReadEnabledInEval: true,
      embedModel: '@cf/baai/bge-m3',
      propositionsPath: 'frozen/derived/propositions.json',
      note: 'Current 全管线 + 真实命题向量语义复用；生产双开关保持 OFF'
    },
    yiveno_memory_sim: {
      anchorsPath: 'frozen/derived/memory-anchors.json',
      anchorsOnlyForRanking: true,
      generateConfigFrozen: true,
      note: 'Current 全管线 + 可追溯记忆锚；锚不生成新事实进结果'
    }
  }
  saveManifest(manifest)
}

async function phaseRunDev(options: {
  persona?: string
  limit?: number
  resume?: string
  arms?: RagMsArmId[]
}): Promise<void> {
  const wallStartedMs = Date.now()
  loadLocalEnvFiles(repoRoot, extensionRoot)
  const apiBase = resolveApiBase()
  let token = await resolveAccessToken(apiBase)
  const selectedArms = options.arms ?? [...RAG_MS_ARMS]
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

  const priorByArm = emptyArmMaps()
  for (const arm of RAG_MS_ARMS) {
    priorByArm[arm] = loadArmJsonl(resolve(outDir, `${arm}.jsonl`))
  }
  if (options.resume) {
    console.log(
      `[rag-memorysim] resume ${runId} arms=${selectedArms.join(',')} prior=` +
        selectedArms.map(a => `${a}:${priorByArm[a].size}`).join(' ')
    )
  }

  const needDreaming = selectedArms.includes('yiveno_dreaming_sem')
  const needMemorySim = selectedArms.includes('yiveno_memory_sim')
  let propFile: DerivedPropositionsFile | null = null
  let anchorFile: DerivedMemoryAnchorsFile | null = null
  if (needDreaming || needMemorySim) {
    await phaseDerive()
    propFile = JSON.parse(
      readFileSync(resolve(RAG_MS_FROZEN_DIR, 'derived/propositions.json'), 'utf8')
    ) as DerivedPropositionsFile
    anchorFile = JSON.parse(
      readFileSync(resolve(RAG_MS_FROZEN_DIR, 'derived/memory-anchors.json'), 'utf8')
    ) as DerivedMemoryAnchorsFile
  }

  freezeClock()

  const outputsByArm = emptyArmLists()
  const ragBaseDocsByPersona = new Map<string, DenseDoc[]>()
  const ragStrongByPersona = new Map<string, RagStrongIndex>()
  const yivenoCorpusByPersona = new Map<string, MemoryItem[]>()
  const ownerByPersona = new Map<string, string>()
  const dreamingNotesByPersona = new Map<string, ReturnType<typeof propositionsToNotes>>()
  const memoryNotesByPersona = new Map<string, ReturnType<typeof memoryAnchorsToNotes>>()

  for (const personaId of personas) {
    console.log(`[rag-memorysim] index persona=${personaId}`)
    const raw = loadCorpus(personaId)
    const ownerId = raw[0]?.ownerId
    if (!ownerId) throw new Error(`empty_corpus:${personaId}`)
    ownerByPersona.set(personaId, ownerId)
    const ragDocs = await buildRagBaseIndex(raw, texts => embed.embedTexts(texts))
    ragBaseDocsByPersona.set(personaId, ragDocs)
    ragStrongByPersona.set(
      personaId,
      await buildRagStrongIndex(raw, async texts => {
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
    if (needDreaming && propFile) {
      dreamingNotesByPersona.set(personaId, propositionsToNotes(personaId, propFile, raw))
    }
    if (needMemorySim && anchorFile) {
      memoryNotesByPersona.set(personaId, memoryAnchorsToNotes(personaId, anchorFile, raw))
    }
  }

  const posTop1: number[] = []
  const negTop1: number[] = []
  for (const clue of clues) {
    const docs = ragBaseDocsByPersona.get(clue.personaId)!
    const [qVec] = await embed.embedTexts([clue.clue])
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
      note: 'E2 Stage0 e2-strong-v3：must_terms 入检索 + rerank 池白名单 + abstain 必填；prompt/Top-30/Top-5 不变'
    }
  }
  manifest.prompts = {
    ragStrongRewrite: strongFrozen.prompts.rewrite,
    ragStrongRerank: strongFrozen.prompts.rerank
  }
  const head = execSync('git rev-parse HEAD', { cwd: repoRoot, encoding: 'utf8' }).trim()
  patchManifestIntegrity(manifest, head)
  if (needDreaming || needMemorySim) {
    manifest.e2ArmDeclarations = {
      yiveno_dreaming_sem: {
        semanticReuseEnabledInEval: true,
        preferReadEnabledInEval: true,
        embedModel: '@cf/baai/bge-m3',
        propositionsPath: 'frozen/derived/propositions.json'
      },
      yiveno_memory_sim: {
        anchorsPath: 'frozen/derived/memory-anchors.json',
        anchorsOnlyForRanking: true,
        generateConfig: anchorFile?.generateConfig ?? null
      }
    }
  }
  const cacheSha = embed.flushCache()
  manifest.embedCacheSha256 = cacheSha
  saveManifest(manifest)
  console.log(
    `[rag-memorysim] E2 strong config frozen id=${RAG_STRONG_CONFIG_ID} promptsSha=${strongFrozen.promptsSha256.slice(0, 12)}…`
  )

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
      const ownerId = ownerByPersona.get(clue.personaId)!

      const runIfNeeded = async (
        arm: RagMsArmId,
        produce: () => Promise<ArmClueOutput>
      ): Promise<void> => {
        if (!selectedArms.includes(arm)) return
        if (isReusableArmRow(priorByArm[arm].get(clue.id), arm)) {
          outputsByArm[arm].push(priorByArm[arm].get(clue.id)!)
          reused += 1
          return
        }
        const out = await produce()
        outputsByArm[arm].push(out)
        reran += 1
      }

      await runIfNeeded('rag_base', () =>
        runRagBaseClue({
          clue,
          docs,
          embedTexts: texts => embed.embedTexts(texts),
          getLastEmbedFullyCached: () => embed.state.lastCallFullyCached,
          abstainThreshold: calibration.threshold
        })
      )

      await runIfNeeded('rag_strong', async () => {
        const hitsBefore = llm.state.cacheHits
        const missesBefore = llm.state.cacheMisses
        const out = await runRagStrongClue({
          clue,
          index: strong,
          embedTexts: texts => embed.embedTexts(texts),
          completeJson: (messages, taskKind) => llm.completeJson(messages, taskKind)
        })
        const llmCacheOnly =
          llm.state.cacheMisses === missesBefore && llm.state.cacheHits > hitsBefore
        return { ...out, cacheHit: llmCacheOnly && embed.state.lastCallFullyCached }
      })

      await runIfNeeded('yiveno_core', () =>
        runYivenoCoreClue({
          clue,
          corpus: yCorpus,
          embedTexts: texts => embed.embedTexts(texts),
          getLastEmbedFullyCached: () => embed.state.lastCallFullyCached
        })
      )

      await runIfNeeded('yiveno_current', () =>
        runYivenoCurrentClue({
          clue,
          corpus: yCorpus,
          cacheHit: false
        })
      )

      if (needDreaming) {
        const packed = dreamingNotesByPersona.get(clue.personaId)!
        await runIfNeeded('yiveno_dreaming_sem', () =>
          runYivenoDreamingSemClue({
            clue,
            corpus: yCorpus,
            ownerId,
            notes: packed.notes,
            embeddings: packed.embeddings,
            cacheHit: false
          })
        )
      }

      if (needMemorySim) {
        const packed = memoryNotesByPersona.get(clue.personaId)!
        await runIfNeeded('yiveno_memory_sim', () =>
          runYivenoMemorySimClue({
            clue,
            corpus: yCorpus,
            ownerId,
            notes: packed.notes,
            embeddings: packed.embeddings,
            cacheHit: false
          })
        )
      }

      if (i % 25 === 0 || i === clues.length) {
        const doneIds = new Set(
          (outputsByArm[selectedArms[0]!] ?? outputsByArm.rag_base).map(r => r.clueId)
        )
        for (const arm of selectedArms) {
          const tail: ArmClueOutput[] = []
          for (const c of clues) {
            if (doneIds.has(c.id)) continue
            const prior = priorByArm[arm].get(c.id)
            if (isReusableArmRow(prior, arm)) tail.push(prior)
          }
          writeArmJsonl(resolve(outDir, `${arm}.jsonl`), [...outputsByArm[arm], ...tail])
        }
      }
    }
  } catch (error) {
    if (isInsufficientBalanceError(error)) {
      console.error(
        `[rag-memorysim] E2 STOP insufficient_balance at clue ${i}/${clues.length}; 禁止重试循环`
      )
      for (const arm of selectedArms) {
        writeArmJsonl(resolve(outDir, `${arm}.jsonl`), outputsByArm[arm])
      }
      throw error
    }
    throw error
  }
  console.log(`[rag-memorysim] arm-rows reused=${reused} reran=${reran}`)

  llm.flushCache()
  const finalCacheSha = embed.flushCache()
  manifest.embedCacheSha256 = finalCacheSha
  saveManifest(manifest)

  for (const arm of selectedArms) {
    writeArmJsonl(resolve(outDir, `${arm}.jsonl`), outputsByArm[arm])
  }

  const metrics: Partial<Record<RagMsArmId, ReturnType<typeof buildArmMetricsReport>>> = {}
  for (const arm of selectedArms) {
    metrics[arm] = buildArmMetricsReport(arm, clues, outputsByArm[arm])
  }

  const strongFailure = selectedArms.includes('rag_strong')
    ? summarizeStrongFailures(outputsByArm.rag_strong)
    : null

  const latencyValidity: Partial<Record<RagMsArmId, string>> = {}
  for (const arm of selectedArms) {
    latencyValidity[arm] = latencyValidityForArm(outputsByArm[arm])
  }

  const report = {
    schemaVersion: 1,
    kind: 'rag-memorysim-e2-dev',
    head,
    runId,
    clueCount: clues.length,
    personas,
    selectedArms,
    abstainThreshold: calibration.threshold,
    strongConfigId: RAG_STRONG_CONFIG_ID,
    strongFailureSurface: strongFailure,
    latencyClock: 'process.hrtime.bigint_ms',
    latencyValidity,
    embed: { model: embed.state.model, dim: embed.state.dim, cacheSha: finalCacheSha },
    llm: {
      model: llm.state.model,
      temperature: llm.state.temperature,
      networkCalls: llm.state.networkCalls,
      cacheHits: llm.state.cacheHits,
      cacheMisses: llm.state.cacheMisses
    },
    metrics,
    errorCountByArm: Object.fromEntries(
      selectedArms.map(arm => [arm, metrics[arm]?.micro.errorCount ?? 0])
    ),
    manifestSha256: sha256File(resolve(RAG_MS_FROZEN_DIR, 'manifest.json')),
    harnessContentSha256: manifest.harnessContentSha256 ?? null,
    recallProdUnchanged: manifest.recallProdUnchanged ?? null,
    holdoutNotRun: true
  }
  writeFileSync(resolve(outDir, 'metrics.json'), `${stableStringify(report)}\n`, 'utf8')
  writeFileSync(
    resolve(RAG_MS_RUNS_DIR, 'latest-metrics.json'),
    `${stableStringify(report)}\n`,
    'utf8'
  )
  console.log('[rag-memorysim] metrics summary')
  for (const arm of selectedArms) {
    const m = metrics[arm]!.micro
    console.log(
      `  ${arm}: R@1=${fmt(m.recallAt1)} R@5=${fmt(m.recallAt5)} MRR=${fmt(m.mrr)} nDCG@5=${fmt(m.ndcgAt5)} negFH=${fmt(m.negativeFalseHitRate)} negAbs=${fmt(m.negativeAbstainRate)} posFalseAbs=${fmt(m.positiveFalseAbstainRate)} fmRescue=${fmt(m.falseMemoryRescueRate)} medLat=${fmt(m.medianLatencyMs)} coldMedLat=${fmt(m.medianColdLatencyMs)} err=${m.errorCount} meanLlm=${fmt(m.meanLlmCalls)}`
    )
  }
  if (strongFailure) {
    console.log(
      `[rag-memorysim] strong failure surface ok=${strongFailure.ok} empty=${strongFailure.llmEmpty} parse=${strongFailure.jsonParse}+${strongFailure.llmJsonMissing} other=${strongFailure.otherError} balance=${strongFailure.insufficientBalance} rate=${strongFailure.errorRate}`
    )
  }
  console.log(`[rag-memorysim] wrote ${outDir}`)
}

function fmt(v: number | null | undefined): string {
  if (v == null || Number.isNaN(v)) return 'na'
  return Number.isInteger(v) ? String(v) : v.toFixed(3)
}

async function phaseHandcheck(): Promise<void> {
  const metricsPath = resolve(RAG_MS_RUNS_DIR, 'latest-metrics.json')
  if (!existsSync(metricsPath)) throw new Error('latest-metrics missing')
  const latest = JSON.parse(readFileSync(metricsPath, 'utf8')) as { runId: string }
  const jsonl = resolve(RAG_MS_RUNS_DIR, latest.runId, 'rag_base.jsonl')
  if (!existsSync(jsonl)) {
    console.log('[rag-memorysim] handcheck skip: rag_base.jsonl missing in latest run')
    return
  }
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
    console.log(
      JSON.stringify({
        clueId: out.clueId,
        stratum: clue.stratum,
        goldId: gold,
        top5: ids.slice(0, 5),
        hand_R_at_5: clue.stratum === 'negative' ? (ids.length === 0 || !hit ? 1 : 0) : hit ? 1 : 0,
        hand_rank: rank > 0 ? rank : null,
        program_abstain: out.abstain
      })
    )
  }
}

export async function runRagMemorysimCli(): Promise<void> {
  const parsed = parseArgs(process.argv)
  const { phase } = parsed
  const runOpts: {
    persona?: string
    limit?: number
    resume?: string
    arms?: RagMsArmId[]
  } = {}
  if (parsed.persona !== undefined) runOpts.persona = parsed.persona
  if (parsed.limit !== undefined) runOpts.limit = parsed.limit
  if (parsed.resume !== undefined) runOpts.resume = parsed.resume
  if (parsed.arms !== undefined) runOpts.arms = parsed.arms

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
  if (phase === 'derive') {
    await phaseDerive()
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
  await phaseFreeze()
  await phaseEmbedSmoke()
  await phaseDerive()
  await phaseRunDev(runOpts)
  await phaseHandcheck()
}
