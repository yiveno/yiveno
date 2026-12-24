#!/usr/bin/env bun
/**
 * 实测生成 lint 存量红基线（eslint + stylelint，(file,rule) 计数配额）。
 * 用法：bun run lint:baseline:generate
 */
import {
  LINT_BASELINE_PATH,
  aggregateLintQuotas,
  collectAllLintFindings,
  gitHeadShort,
  writeJson
} from './lib.mjs'

const findings = collectAllLintFindings()
const entries = aggregateLintQuotas(findings)
const hitCount = entries.reduce((n, e) => n + e.count, 0)

const payload = {
  generatedAt: new Date().toISOString(),
  head: gitHeadShort(),
  schema: 'file-rule-quota-v1',
  count: entries.length,
  hitCount,
  errorCount: entries.filter(e => e.severity === 'error').length,
  warningCount: entries.filter(e => e.severity === 'warning').length,
  entries
}

writeJson(LINT_BASELINE_PATH, payload)
console.log(
  `[lint:baseline:generate] 写入 ${LINT_BASELINE_PATH} · HEAD=${payload.head} · ${payload.count} pair / ${payload.hitCount} hit（error ${payload.errorCount} / warning ${payload.warningCount}）`
)
