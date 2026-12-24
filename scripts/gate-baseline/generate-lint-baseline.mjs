#!/usr/bin/env bun
/**
 * 实测生成 lint 存量红基线（eslint + stylelint，逐条 file+rule+line+column）。
 * 用法：bun run lint:baseline:generate
 */
import {
  LINT_BASELINE_PATH,
  collectAllLintFindings,
  gitHeadShort,
  lintFingerprint,
  writeJson
} from './lib.mjs'

const findings = collectAllLintFindings()
const seen = new Set()
const entries = []
for (const f of findings) {
  const fp = lintFingerprint(f)
  if (seen.has(fp)) continue
  seen.add(fp)
  entries.push(f)
}

const payload = {
  generatedAt: new Date().toISOString(),
  head: gitHeadShort(),
  count: entries.length,
  errorCount: entries.filter(e => e.severity === 'error').length,
  warningCount: entries.filter(e => e.severity === 'warning').length,
  entries
}

writeJson(LINT_BASELINE_PATH, payload)
console.log(
  `[lint:baseline:generate] 写入 ${LINT_BASELINE_PATH} · HEAD=${payload.head} · 共 ${payload.count}（error ${payload.errorCount} / warning ${payload.warningCount}）`
)
