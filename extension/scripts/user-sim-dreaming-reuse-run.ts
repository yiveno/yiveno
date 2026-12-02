/**
 * user-sim Dreaming 命题复用评测 CLI：
 * 读取冻结 runs-dreaming/latest.json，配对 OFF / ON-字面，写出 runs-dreaming-reuse。
 * 不翻生产开关；不调真实 LLM / 真实命题向量。
 */

import { execSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import {
  runDreamingReuseEval,
  type FrozenDreamingReport
} from '../tests/eval/dreaming-reuse/run-dreaming-reuse-eval'

const scriptDir = dirname(fileURLToPath(import.meta.url))
const extensionRoot = resolve(scriptDir, '..')
const repoRoot = resolve(extensionRoot, '..')
const frozenPath = resolve(extensionRoot, 'tests/eval/user-sim/runs-dreaming/latest.json')
const runsDir = resolve(extensionRoot, 'tests/eval/user-sim/runs-dreaming-reuse')

function resolveGitHead(): string {
  try {
    return execSync('git rev-parse HEAD', { cwd: repoRoot, encoding: 'utf8' }).trim()
  } catch {
    return 'unknown'
  }
}

function stampFromDate(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}_${pad(date.getUTCHours())}-${pad(date.getUTCMinutes())}-${pad(date.getUTCSeconds())}`
}

export async function runUserSimDreamingReuseCli(): Promise<void> {
  if (!existsSync(frozenPath)) {
    throw new Error(`missing frozen dreaming report: ${frozenPath}`)
  }
  const frozenReport = JSON.parse(readFileSync(frozenPath, 'utf8')) as FrozenDreamingReport
  if (!frozenReport.personas || Object.keys(frozenReport.personas).length === 0) {
    throw new Error('frozen dreaming report has no personas')
  }

  const head = resolveGitHead()
  const startedAt = new Date()
  const report = await runDreamingReuseEval({
    frozenReport,
    head,
    frozenPathHint: 'tests/eval/user-sim/runs-dreaming/latest.json'
  })

  for (const [personaId, persona] of Object.entries(report.personas)) {
    const ep = persona.eligiblePositive
    const wq = persona.writeQuality
    console.log(
      `dreaming-reuse · ${personaId} · eligible=${ep.n} Δhit@1=${ep.deltaHitAt1.toFixed(3)} reg=${ep.regressionRate.toFixed(3)} expiredHarm=${persona.harm.expiredHarm} wrongProp=${persona.harm.wrongPropositionHarm} verdict=${persona.verdict} skipMissing=${wq.skippedMissingSources} verbatimRecalc=${wq.verbatimRateRecalc.toFixed(3)}`
    )
    if (wq.skippedMissingSources > 0) {
      console.error(
        `dreaming-reuse STOP · ${personaId} skippedMissingSources=${wq.skippedMissingSources} ids=${wq.skippedMissingSourceIds.join(',')}`
      )
    }
  }

  const agg = report.aggregate.eligiblePositive
  console.log(
    `dreaming-reuse · aggregate · eligible=${agg.n} Δhit@1=${agg.deltaHitAt1.toFixed(3)} reg=${agg.regressionRate.toFixed(3)} expiredHarm=${report.aggregate.harm.expiredHarm} wrongProp=${report.aggregate.harm.wrongPropositionHarm} verdict=${report.aggregate.verdict} semantic=${report.semanticArm.status}`
  )

  if (Object.values(report.personas).some(p => p.writeQuality.skippedMissingSources > 0)) {
    throw new Error('stopped: skippedMissingSources > 0（冻结 sourceId 与同 seed 数据集对不上）')
  }
  if (report.aggregate.harm.expiredHarm !== 0) {
    throw new Error(`stopped: expiredHarm=${report.aggregate.harm.expiredHarm}（期望 0）`)
  }

  mkdirSync(runsDir, { recursive: true })
  const stamp = stampFromDate(startedAt)
  const runPath = resolve(runsDir, `run-${stamp}_${head.slice(0, 8)}.json`)
  const payload = `${JSON.stringify(report, null, 2)}\n`
  writeFileSync(runPath, payload, 'utf8')
  writeFileSync(resolve(runsDir, 'latest.json'), payload, 'utf8')
  console.log(`wrote run → ${runPath}`)
}
