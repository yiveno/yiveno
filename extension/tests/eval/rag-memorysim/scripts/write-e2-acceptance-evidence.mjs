/**
 * E2-C4：六臂 JSONL + clues-dev 重算 micro，写 metrics.json + e2-acceptance-evidence.json。
 * bun tests/eval/rag-memorysim/scripts/write-e2-acceptance-evidence.mjs [runId]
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
const runId = process.argv[2] ?? 'run-2026-12-06_05-44-00'
const runDir = resolve(root, 'tests/eval/rag-memorysim/runs', runId)
const frozenDir = resolve(root, 'tests/eval/rag-memorysim/frozen')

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
  const { computeHarnessContentSha256, checkRecallProdUnchanged } =
    await server.ssrLoadModule('/tests/eval/rag-memorysim/harness-integrity.ts')
  const { RAG_STRONG_CONFIG_ID } = await server.ssrLoadModule(
    '/tests/eval/rag-memorysim/strong-config.ts'
  )

  const cluesRaw = JSON.parse(readFileSync(resolve(frozenDir, 'clues-dev.json'), 'utf8'))
  const clues = Array.isArray(cluesRaw) ? cluesRaw : cluesRaw.clues

  const armFiles = ARM_ORDER.filter(a => existsSync(resolve(runDir, `${a}.jsonl`)))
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
  const recallProdUnchanged = checkRecallProdUnchanged({
    repoRoot,
    finalHead: head
  })

  // 更新 manifest harness / finalHead 表述字段（finalHead=开跑前 HEAD 钉死 02983fbd）
  const manifestPath = resolve(frozenDir, 'manifest.json')
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'))
  const e2OpenHead = '02983fbd287a21506fcbc97f6f24b28fcdffb43d'
  manifest.harnessContentSha256 = harnessContentSha256
  manifest.finalHead = e2OpenHead
  manifest.e2ClosureHead = head
  manifest.recallProdUnchanged = recallProdUnchanged
  if (!manifest.notes) manifest.notes = []
  const noteHarness = `E2-C4 harnessContentSha256=${harnessContentSha256.slice(0, 16)}…（排除 scripts/）`
  if (!manifest.notes.some(n => String(n).includes('E2-C4 harnessContentSha256'))) {
    manifest.notes.push(noteHarness)
  }
  const noteFinal = `E2 finalHead=${e2OpenHead.slice(0, 12)} = 开跑前 HEAD（非提交后）；e2ClosureHead=${head.slice(0, 12)}`
  if (!manifest.notes.some(n => String(n).includes('E2 finalHead='))) {
    manifest.notes.push(noteFinal)
  }
  writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8')

  const strongFailure = armFiles.includes('rag_strong')
    ? summarizeStrongFailures(rowsByArm.rag_strong)
    : null

  const latencyValidity = Object.fromEntries(
    armFiles.map(a => [a, latencyValidityForArm(a, rowsByArm[a])])
  )
  const errorCountByArm = Object.fromEntries(
    armFiles.map(a => [a, recomputed[a].micro.errorCount ?? 0])
  )

  const report = {
    schemaVersion: 1,
    kind: 'rag-memorysim-e2-dev',
    head: e2OpenHead,
    e2ClosureHead: head,
    runId,
    clueCount: clues.length,
    selectedArms: armFiles,
    strongConfigId: RAG_STRONG_CONFIG_ID,
    strongFailureSurface: strongFailure,
    latencyClock: 'process.hrtime.bigint_ms',
    latencyValidity,
    embed: {
      model: '@cf/baai/bge-m3',
      dim: 1024,
      note: 'dim 来自跑次；cacheSha 见各臂 jsonl 外 embed-cache'
    },
    llm: {
      status: 'unavailable',
      reason:
        'rag-memorysim llm-client 仅服务 rag_strong（DeepSeek 直连）；yiveno_* 理解走 hosted completer，本批 metrics 未汇总 hosted 网络计数。各臂 meanLlmCalls 见 micro。'
    },
    metrics: Object.fromEntries(armFiles.map(a => [a, recomputed[a]])),
    errorCountByArm,
    manifestSha256: sha256File(manifestPath),
    harnessContentSha256,
    recallProdUnchanged,
    holdoutNotRun: true
  }

  const metricsPath = resolve(runDir, 'metrics.json')
  writeFileSync(metricsPath, `${JSON.stringify(report, null, 2)}\n`, 'utf8')
  writeFileSync(
    resolve(root, 'tests/eval/rag-memorysim/runs/latest-metrics.json'),
    `${JSON.stringify(report, null, 2)}\n`,
    'utf8'
  )

  // 二次对拍：读回 metrics 再 diff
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
    if (diffs.length) allMicroMatch = false
    checks[arm] = {
      n: rows.length,
      uniqueClueIds: new Set(rows.map(r => r.clueId)).size,
      errorCount: again.errorCount,
      diffs,
      microMatch: diffs.length === 0
    }
    if (checks[arm].n !== 896 || checks[arm].uniqueClueIds !== 896) allMicroMatch = false
  }

  const evidence = {
    runId,
    arms: armFiles,
    checks,
    allMicroMatch,
    strongFailureSurface: strongFailure,
    harnessContentSha256,
    manifestSha256: report.manifestSha256,
    writtenMetricsPath: metricsPath
  }
  const outPath = resolve(runDir, 'e2-acceptance-evidence.json')
  writeFileSync(outPath, `${JSON.stringify(evidence, null, 2)}\n`, 'utf8')
  console.log(JSON.stringify(evidence, null, 2))
  console.log(`[e2-acceptance] wrote ${outPath}`)
  if (!evidence.allMicroMatch) process.exitCode = 2
} finally {
  await server.close()
}
