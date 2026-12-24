#!/usr/bin/env bun
/**
 * 实测生成 test:must 存量红基线（失败用例 file + fullName）。
 * 用法：bun run test:must:baseline:generate
 */
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  ROOT,
  TEST_MUST_BASELINE_FLOOR,
  TEST_MUST_BASELINE_PATH,
  collectTestMustFailuresFromVitestJson,
  gitHeadShort,
  runCapture,
  testMustFingerprint,
  writeJson
} from './lib.mjs'

const tmp = mkdtempSync(join(tmpdir(), 'yiveno-must-baseline-'))
const jsonPath = join(tmp, 'vitest-must.json')

try {
  const result = runCapture(
    join(ROOT, 'extension'),
    ['bunx', 'vitest', 'run', 'tests/eval', '--reporter=json', `--outputFile=${jsonPath}`],
    { maxBuffer: 128 * 1024 * 1024 }
  )
  // vitest 有失败时 exit≠0；基线生成仍继续
  if (result.status !== 0 && result.status !== 1) {
    console.error(result.stderr || result.stdout)
    throw new Error(`vitest 异常退出码 ${result.status}`)
  }

  const failures = collectTestMustFailuresFromVitestJson(jsonPath)
  const seen = new Set()
  const entries = []
  for (const f of failures) {
    const fp = testMustFingerprint(f)
    if (seen.has(fp)) continue
    seen.add(fp)
    entries.push(f)
  }

  if (entries.length < TEST_MUST_BASELINE_FLOOR) {
    console.error(
      `[test:must:baseline:generate] 失败数 ${entries.length} < 地板 ${TEST_MUST_BASELINE_FLOOR}；拒绝写入（须 caseId 级拆分后再生成）`
    )
    process.exit(1)
  }

  const payload = {
    generatedAt: new Date().toISOString(),
    head: gitHeadShort(),
    floor: TEST_MUST_BASELINE_FLOOR,
    count: entries.length,
    entries
  }
  writeJson(TEST_MUST_BASELINE_PATH, payload)
  console.log(
    `[test:must:baseline:generate] 写入 ${TEST_MUST_BASELINE_PATH} · HEAD=${payload.head} · 失败 ${payload.count}（地板 ${TEST_MUST_BASELINE_FLOOR}）`
  )
  for (const e of entries) {
    console.log(`  - ${e.file} · ${e.fullName}`)
  }
} finally {
  rmSync(tmp, { recursive: true, force: true })
}
