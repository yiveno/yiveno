/**
 * E3：六臂 holdout JSONL + clues-holdout 重算 micro，写 metrics.json + e3-acceptance-evidence.json。
 * 不改写 frozen clues；不提交 derived/embed-cache/llm-cache。
 *
 * bun tests/eval/rag-memorysim/scripts/write-e3-acceptance-evidence.mjs [runId]
 */
import { createServer } from 'vite'
import { resolve, dirname } from 'node:path'
import { readFileSync, writeFileSync, existsSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { execSync } from 'node:child_process'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..')
const repoRoot = resolve(root, '..')
const stubs = resolve(root, 'tests/eval/rag-memorysim/stubs')
const runId = process.argv[2]
if (!runId) {
  console.error('usage: write-e3-acceptance-evidence.mjs <runId>')
  process.exit(1)
}
const runDir = resolve(root, 'tests/eval/rag-memorysim/runs', runId)
const frozenDir = resolve(root, 'tests/eval/rag-memorysim/frozen')
const EXPECTED_N = 404

const ARM_ORDER = [
  'rag_base',
  'rag_strong',
  'yiveno_current',
  'yiveno_core',
  'yiveno_dreaming_sem',
  'yiveno_memory_sim'
]

function almostEqual(a, b) {
  if (a == null && b == null) return true
  if (typeof a !== 'number' || typeof b !== 'number') return a === b
  if (Number.isNaN(a) && Number.isNaN(b)) return true
  return Math.abs(a - b) <= 1e-9
}

function sha256File(path) {
  return createHash('sha256').update(readFileSync(path)).digest('hex')
}

function loadJsonl(path) {
  return readFileSync(path, 'utf8')
    .split('\n')
    .filter(Boolean)
    .map(l => JSON.parse(l))
}

function summarizeStrongFailures(rows) {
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

function latencyValidityForArm(arm, rows) {
  if (rows.length === 0) return 'empty'
  const invalid = rows.filter(r => !(typeof r.latencyMs === 'number' && r.latencyMs > 0)).length
  if (invalid > 0) return `invalid_zero_or_missing_latency_rows:${invalid}`
  if (
    arm === 'yiveno_current' ||
    arm === 'yiveno_dreaming_sem' ||
    arm === 'yiveno_memory_sim'
  ) {
    const unverifiable = rows.filter(
      r =>
        r.cacheState?.parseHostedReuse === 'unverifiable' ||
        r.cacheState?.parseHostedReuse == null
    ).length
    if (unverifiable > 0) return 'warm_or_mixed_cache'
  }
  if (arm === 'rag_base' || arm === 'yiveno_core') {
    const coldOk = rows.every(
      r => r.cacheHit !== true && r.cacheState?.queryEmbedCacheHit === false
    )
    if (coldOk) return 'valid_query_embed_cold_bypass'
    if (rows.some(r => r.cacheHit === true)) return 'warm_or_mixed_cache'
  }
  return 'valid_wall_clock_hrtime'
}

const MICRO_KEYS = [
  'n',
  'recallAt1',
  'recallAt5',
  'mrr',
  'ndcgAt5',
  'negativeFalseHitRate',
  'negativeAbstainRate',
  'positiveFalseAbstainRate',
  'falseMemoryRescueRate',
  'medianLatencyMs',
  'medianColdLatencyMs',
  'meanLlmCalls',
  'errorCount'
]

const server = await createServer({
  configFile: false,
  root,
  resolve: {
    alias: [
      {
        find: '@/core/dreaming/dreaming-constants',
        replacement: resolve(stubs, 'eval-dreaming-constants.ts')
      },
      { find: '@', replacement: resolve(root, 'src') }
    ]
  },
  server: { middlewareMode: true },
  appType: 'custom'
})

try {
  const { buildArmMetricsReport } = await server.ssrLoadModule(
    '/tests/eval/rag-memorysim/metrics-agg.ts'
  )
  const { computeHarnessContentSha256 } = await server.ssrLoadModule(
    '/tests/eval/rag-memorysim/harness-integrity.ts'
  )
  const { RAG_STRONG_CONFIG_ID } = await server.ssrLoadModule(
    '/tests/eval/rag-memorysim/strong-config.ts'
  )
  const { stableStringify } = await server.ssrLoadModule('/tests/eval/rag-memorysim/hash-util.ts')

  const clues = JSON.parse(readFileSync(resolve(frozenDir, 'clues-holdout.json'), 'utf8'))
  if (!Array.isArray(clues) || clues.length !== EXPECTED_N) {
    throw new Error(`holdout_clue_count_mismatch:${clues?.length}`)
  }

  const armFiles = ARM_ORDER.filter(a => existsSync(resolve(runDir, `${a}.jsonl`)))
  if (armFiles.length !== 6) {
    throw new Error(`expected_six_arms_got:${armFiles.join(',')}`)
  }
  const rowsByArm = Object.fromEntries(
    armFiles.map(a => [a, loadJsonl(resolve(runDir, `${a}.jsonl`))])
  )
  const recomputed = {}
  for (const arm of armFiles) {
    recomputed[arm] = buildArmMetricsReport(arm, clues, rowsByArm[arm])
  }

  const head = execSync('git rev-parse HEAD', { cwd: repoRoot, encoding: 'utf8' }).trim()
  const harnessContentSha256 = computeHarnessContentSha256(
    resolve(root, 'tests/eval/rag-memorysim')
  )
  const manifestPath = resolve(frozenDir, 'manifest.json')
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'))
  const manifestHarness = manifest.harnessContentSha256 ?? null

  const priorMetricsPath = resolve(runDir, 'metrics.json')
  const prior = existsSync(priorMetricsPath)
    ? JSON.parse(readFileSync(priorMetricsPath, 'utf8'))
    : {}

  const strongFailure = summarizeStrongFailures(rowsByArm.rag_strong)
  const latencyValidity = Object.fromEntries(
    armFiles.map(a => [a, latencyValidityForArm(a, rowsByArm[a])])
  )
  const errorCountByArm = Object.fromEntries(
    armFiles.map(a => [a, recomputed[a].micro.errorCount ?? 0])
  )

  const report = {
    schemaVersion: 1,
    kind: 'rag-memorysim-e3-holdout',
    split: 'holdout',
    head,
    runId,
    clueCount: clues.length,
    personas: [...new Set(clues.map(c => c.personaId))],
    selectedArms: armFiles,
    armIsolation: prior.armIsolation ?? 'process',
    abstainThreshold: prior.abstainThreshold ?? manifest.ragBaseAbstainCalibration?.threshold,
    abstainThresholdSource: prior.abstainThresholdSource ?? 'frozen_dev',
    strongConfigId: RAG_STRONG_CONFIG_ID,
    strongFailureSurface: strongFailure,
    latencyClock: 'process.hrtime.bigint_ms',
    latencyValidity,
    embed: prior.embed ?? { model: '@cf/baai/bge-m3', dim: 1024 },
    llm: prior.llm ?? { status: 'from_arm_jsonl' },
    metrics: Object.fromEntries(armFiles.map(a => [a, recomputed[a]])),
    errorCountByArm,
    manifestSha256: sha256File(manifestPath),
    harnessContentSha256,
    recallProdUnchanged: manifest.recallProdUnchanged ?? prior.recallProdUnchanged ?? null,
    holdoutNotRun: false
  }

  const metricsPath = resolve(runDir, 'metrics.json')
  writeFileSync(metricsPath, `${stableStringify(report)}\n`, 'utf8')
  writeFileSync(
    resolve(root, 'tests/eval/rag-memorysim/runs/latest-metrics.json'),
    `${stableStringify(report)}\n`,
    'utf8'
  )

  const stored = JSON.parse(readFileSync(metricsPath, 'utf8'))
  const checks = {}
  let allMicroMatch = true
  for (const arm of armFiles) {
    const rows = rowsByArm[arm]
    const baseline = stored.metrics[arm].micro
    const again = buildArmMetricsReport(arm, clues, rows).micro
    const diffs = []
    for (const k of MICRO_KEYS) {
      if (!almostEqual(baseline[k], again[k])) {
        diffs.push({ key: k, stored: baseline[k], recomputed: again[k] })
      }
    }
    const unique = new Set(rows.map(r => r.clueId)).size
    if (diffs.length) allMicroMatch = false
    if (rows.length !== EXPECTED_N || unique !== EXPECTED_N) allMicroMatch = false
    checks[arm] = {
      n: rows.length,
      uniqueClueIds: unique,
      errorCount: again.errorCount,
      diffs,
      microMatch: diffs.length === 0
    }
  }

  const shaTriple = {
    manifest: manifestHarness,
    metrics: stored.harnessContentSha256,
    evidence: harnessContentSha256
  }
  const harnessShaConsistent =
    shaTriple.manifest === shaTriple.metrics && shaTriple.metrics === shaTriple.evidence

  const emptyParseOther =
    strongFailure.llmEmpty + strongFailure.jsonParse + strongFailure.llmJsonMissing + strongFailure.otherError
  const strongFailRate = strongFailure.n === 0 ? 1 : emptyParseOther / strongFailure.n

  const evidence = {
    runId,
    split: 'holdout',
    holdoutNotRun: false,
    arms: armFiles,
    checks,
    allMicroMatch,
    strongFailureSurface: strongFailure,
    strongFailureRateEmptyParseOther: strongFailRate,
    insufficientBalance: strongFailure.insufficientBalance,
    latencyValidity,
    harnessContentSha256,
    harnessShaTriple: shaTriple,
    harnessShaConsistent,
    manifestSha256: report.manifestSha256,
    writtenMetricsPath: metricsPath
  }
  const outPath = resolve(runDir, 'e3-acceptance-evidence.json')
  writeFileSync(outPath, `${stableStringify(evidence)}\n`, 'utf8')
  console.log(JSON.stringify(evidence, null, 2))
  console.log(`[e3-acceptance] wrote ${outPath}`)
  if (!evidence.allMicroMatch || !harnessShaConsistent) process.exitCode = 2
  if (strongFailure.insufficientBalance > 0 || strongFailRate > 0.15) process.exitCode = 3
} finally {
  await server.close()
}
