#!/usr/bin/env bun
/**
 * 发布动作前置：工作区须干净（无未提交改动）。
 * 用法：bun ./scripts/require-clean-worktree.mjs [--label=deploy:worker]
 */

import { spawnSync } from 'node:child_process'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const labelArg = process.argv.find(a => a.startsWith('--label='))
const label = labelArg ? labelArg.slice('--label='.length) : 'release'
const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..')

const result = spawnSync('git', ['status', '--porcelain'], {
  encoding: 'utf8',
  cwd: repoRoot
})

if (result.error) {
  console.error(`ERR ${label}: 无法执行 git status：${result.error.message}`)
  process.exit(1)
}

if (result.status !== 0) {
  console.error(`ERR ${label}: git status 失败（exit ${result.status}）`)
  if (result.stderr) console.error(result.stderr.trim())
  process.exit(1)
}

const dirty = (result.stdout || '').trim()
if (dirty) {
  console.error(`ERR ${label}: 工作区不干净，拒绝发布。请先提交或清理未提交改动：`)
  console.error(dirty)
  process.exit(1)
}

console.log(`OK ${label}: 工作区干净`)
