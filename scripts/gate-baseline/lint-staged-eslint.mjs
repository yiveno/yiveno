#!/usr/bin/env bun
/**
 * lint-staged 用：先 eslint --fix，再对残留 finding 做增量判定（存量红放行）。
 * 参数：--cwd <workspaceAbsOrRel> -- <files relative to cwd…>
 */
import { join, resolve } from 'node:path'
import {
  ROOT,
  collectEslintFindings,
  diffLintFindings,
  formatLintDiffReport,
  loadLintBaseline,
  runCapture,
  toRepoRelative
} from './lib.mjs'

const argv = process.argv.slice(2)
const cwdIdx = argv.indexOf('--cwd')
if (cwdIdx < 0 || !argv[cwdIdx + 1]) {
  console.error('用法: lint-staged-eslint.mjs --cwd <dir> -- <files…>')
  process.exit(2)
}
const workspaceDir = resolve(ROOT, argv[cwdIdx + 1])
const dash = argv.indexOf('--')
const files = dash >= 0 ? argv.slice(dash + 1) : argv.slice(cwdIdx + 2).filter(a => a !== '--')
if (files.length === 0) process.exit(0)

const fix = runCapture(workspaceDir, [
  'bunx',
  'eslint',
  ...files,
  '--no-cache',
  '--fix',
  '--no-warn-ignored'
])
if (fix.stdout) process.stdout.write(fix.stdout)
if (fix.stderr) process.stderr.write(fix.stderr)

const findings = collectEslintFindings(workspaceDir, files)
const baseline = loadLintBaseline()
const diff = diffLintFindings(findings, baseline.entries)
console.log(
  formatLintDiffReport(diff, {
    label: `lint-staged:eslint(${toRepoRelative(workspaceDir) || '.'})`
  })
)

if (diff.added.length > 0) {
  process.exit(1)
}
process.exit(0)
