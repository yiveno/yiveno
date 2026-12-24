#!/usr/bin/env bun
/**
 * test:must 增量判定：只拦新增失败；存量红放行并计数汇报。
 * 用法：bun run test:must:incremental
 */
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  ROOT,
  collectTestMustFailuresFromVitestJson,
  diffTestMustFindings,
  formatTestMustDiffReport,
  loadTestMustBaseline,
  runCapture
} from './lib.mjs'

const baseline = loadTestMustBaseline()
const tmp = mkdtempSync(join(tmpdir(), 'yiveno-must-incr-'))
const jsonPath = join(tmp, 'vitest-must.json')

try {
  const result = runCapture(
    join(ROOT, 'extension'),
    ['bunx', 'vitest', 'run', 'tests/eval', '--reporter=json', `--outputFile=${jsonPath}`],
    { maxBuffer: 128 * 1024 * 1024 }
  )
  if (result.status !== 0 && result.status !== 1) {
    console.error(result.stderr || result.stdout)
    throw new Error(`vitest 异常退出码 ${result.status}`)
  }

  const current = collectTestMustFailuresFromVitestJson(jsonPath)
  const diff = diffTestMustFindings(current, baseline.entries)
  console.log(formatTestMustDiffReport(diff))
  console.log(
    `[test:must:incremental] 基线 HEAD=${baseline.head} · 基线条数=${baseline.entries.length} · 当前失败=${current.length}`
  )

  if (diff.added.length > 0) {
    process.exit(1)
  }
  process.exit(0)
} finally {
  rmSync(tmp, { recursive: true, force: true })
}
