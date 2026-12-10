/**
 * 容量压测 harness CLI（批 1：1k 基线 + 设计点）。
 * 用法：cd extension && bun scripts/capacity-harness-run.mjs
 *
 * 环境变量：
 * - CAPACITY_RECALL_LIMIT / CAPACITY_ECHO_LIMIT：限流
 * - CAPACITY_BASELINE_ONLY=1：只跑基线
 * - CAPACITY_PROFILE=1：剖析模式（默认 100 线索 × 两态），只出耗时构成
 *
 * 禁止用 tail 管道吞输出；进度写 stdout。
 */

import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import {
  compactCapacityReport,
  runCapacityHarness,
  summarizeLatencyProfile
} from '../tests/eval/capacity/run-harness'
import { capacityLog } from '../tests/eval/capacity/progress'

const scriptDir = dirname(fileURLToPath(import.meta.url))
const extensionRoot = resolve(scriptDir, '..')
const outDir = resolve(extensionRoot, 'tests/eval/capacity/runs')

function envInt(name: string): number | undefined {
  const raw = process.env[name]
  if (!raw) return undefined
  const n = Number(raw)
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : undefined
}

export async function runCapacityHarnessCli(): Promise<void> {
  const profile = process.env.CAPACITY_PROFILE === '1'
  const recallLimit = profile
    ? (envInt('CAPACITY_RECALL_LIMIT') ?? 100)
    : envInt('CAPACITY_RECALL_LIMIT')
  const echoLimit = profile ? (envInt('CAPACITY_ECHO_LIMIT') ?? 20) : envInt('CAPACITY_ECHO_LIMIT')
  const baselineOnly = process.env.CAPACITY_BASELINE_ONLY === '1'

  capacityLog('CLI 启动', {
    profile,
    recallLimit: recallLimit ?? 'all',
    echoLimit: echoLimit ?? 'all',
    baselineOnly
  })

  const report = await runCapacityHarness({
    ...(recallLimit !== undefined ? { recallLimit } : {}),
    ...(echoLimit !== undefined ? { echoLimit } : {}),
    ...(baselineOnly ? { baselineOnly: true } : {})
  })

  const compact = compactCapacityReport(report)
  mkdirSync(outDir, { recursive: true })
  const stamp = new Date().toISOString().replace(/[:.]/g, '-')
  const tag = profile ? 'profile' : 'run'
  const outPath = resolve(outDir, `${tag}-${stamp}.json`)
  const latestPath = resolve(outDir, profile ? 'latest-profile.json' : 'latest.json')
  writeFileSync(outPath, JSON.stringify(compact, null, 2))
  writeFileSync(latestPath, JSON.stringify(compact, null, 2))

  const baseProf = summarizeLatencyProfile(report.baseline)
  const designProf = summarizeLatencyProfile(report.design)
  capacityLog('耗时剖析 · 1k', baseProf)
  if (!baselineOnly) {
    capacityLog('耗时剖析 · 设计点', designProf)
  }

  // 粗判：若 keyword+cosine 占 total 主导 → 产品管线；若 idb/deser/重建占比高 → harness（现已压到 ≈0）
  const designAvg = designProf.avgTotalMs || baseProf.avgTotalMs
  const productShare =
    designAvg > 0
      ? (designProf.avgKeywordMs + designProf.avgCosineMs + designProf.avgFusionMs) / designAvg
      : 0
  capacityLog('归因初判', {
    productPathShare: Math.round(productShare * 1000) / 1000,
    note:
      productShare >= 0.85
        ? '主耗时在 keyword/cosine/fusion（产品管线）；harness 共享索引后 idb/deser≈0'
        : '仍有显著非产品份额，继续查 harness'
  })

  capacityLog('门禁', {
    passed: report.gates.filter(g => g.passed).length,
    total: report.gates.length,
    outPath
  })
  for (const g of report.gates) {
    capacityLog(`${g.passed ? 'PASS' : 'FAIL'} ${g.id}`, { detail: g.detail })
  }
  capacityLog('dropDiagnosis', report.dropDiagnosis)
  capacityLog(report.disclaimer)

  if (!profile && report.gates.some(g => !g.passed)) {
    process.exitCode = 2
  }
}
