#!/usr/bin/env bun
/**
 * lint-staged 用：先 stylelint --fix，再对残留 finding 做增量判定（存量红放行）。
 * 参数：--cwd <workspaceAbsOrRel> [--config <configRelToCwd>] -- <files…>
 * files 可为相对 cwd，或已带 ../packages/... 的路径（probe 场景）。
 */
import { resolve } from 'node:path'
import {
  ROOT,
  collectStylelintFindings,
  diffLintFindings,
  formatLintDiffReport,
  loadLintBaseline,
  runCapture,
  sortLintFindings,
  toRepoRelative
} from './lib.mjs'

const argv = process.argv.slice(2)
const cwdIdx = argv.indexOf('--cwd')
if (cwdIdx < 0 || !argv[cwdIdx + 1]) {
  console.error('用法: lint-staged-stylelint.mjs --cwd <dir> [--config <cfg>] -- <files…>')
  process.exit(2)
}
const workspaceDir = resolve(ROOT, argv[cwdIdx + 1])
const configIdx = argv.indexOf('--config')
const configArg = configIdx >= 0 ? argv[configIdx + 1] : null
const dash = argv.indexOf('--')
const files = dash >= 0 ? argv.slice(dash + 1) : []
if (files.length === 0) process.exit(0)

const fixArgs = ['bunx', 'stylelint', ...files, '--no-cache', '--fix']
if (configArg) fixArgs.push('--config', configArg)
const fix = runCapture(workspaceDir, fixArgs)
if (fix.stdout) process.stdout.write(fix.stdout)
if (fix.stderr) process.stderr.write(fix.stderr)

// 与全量 collectAllLintFindings 一致：先按 file|rule|line|column 去重，再聚配额
const findings = sortLintFindings(collectStylelintFindings(workspaceDir, files))
const baseline = loadLintBaseline()
const diff = diffLintFindings(findings, baseline.entries)
console.log(
  formatLintDiffReport(diff, {
    label: `lint-staged:stylelint(${toRepoRelative(workspaceDir) || '.'})`
  })
)

if (diff.added.length > 0) {
  process.exit(1)
}
process.exit(0)
