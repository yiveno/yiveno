#!/usr/bin/env bun
/**
 * lint 增量判定：只拦新增红；存量红放行并计数汇报。
 * 用法：bun run lint:incremental
 * 可选：--files a.ts b.vue …（仅扫这些仓根相对路径）
 */
import { join } from 'node:path'
import {
  ROOT,
  collectAllLintFindings,
  collectEslintFindings,
  collectStylelintFindings,
  diffLintFindings,
  formatLintDiffReport,
  loadLintBaseline,
  sortLintFindings,
  toRepoRelative
} from './lib.mjs'

const args = process.argv.slice(2)
const fileIdx = args.indexOf('--files')
/** @type {string[]} */
let onlyFiles = []
if (fileIdx >= 0) {
  onlyFiles = args.slice(fileIdx + 1).filter(a => !a.startsWith('--'))
}

/**
 * @param {string[]} repoRels
 */
function collectScoped(repoRels) {
  /** @type {import('./lib.mjs').LintFinding[]} */
  const all = []
  /** @type {Record<string, string[]>} */
  const eslintByWs = { extension: [], worker: [], website: [], root: [] }
  /** @type {Record<string, string[]>} */
  const styleByWs = { extension: [], website: [], root: [] }

  for (const rel of repoRels) {
    const norm = rel.replace(/^\.\//, '')
    if (norm.startsWith('extension/')) {
      const local = norm.slice('extension/'.length)
      eslintByWs.extension.push(local)
      if (/\.(css|vue)$/.test(local)) styleByWs.extension.push(local)
    } else if (norm.startsWith('worker/')) {
      eslintByWs.worker.push(norm.slice('worker/'.length))
    } else if (norm.startsWith('website/')) {
      const local = norm.slice('website/'.length)
      eslintByWs.website.push(local)
      if (/\.(css|vue)$/.test(local)) styleByWs.website.push(local)
    } else if (/\.(ts|tsx|js|jsx|mjs|cjs|vue)$/.test(norm)) {
      eslintByWs.root.push(norm)
    } else if (/\.(css|scss)$/.test(norm)) {
      styleByWs.root.push(norm)
    }
  }

  if (eslintByWs.extension.length) {
    all.push(...collectEslintFindings(join(ROOT, 'extension'), eslintByWs.extension))
  }
  if (eslintByWs.worker.length) {
    all.push(...collectEslintFindings(join(ROOT, 'worker'), eslintByWs.worker))
  }
  if (eslintByWs.website.length) {
    all.push(...collectEslintFindings(join(ROOT, 'website'), eslintByWs.website))
  }
  if (eslintByWs.root.length) {
    all.push(...collectEslintFindings(ROOT, eslintByWs.root))
  }
  if (styleByWs.extension.length) {
    all.push(...collectStylelintFindings(join(ROOT, 'extension'), styleByWs.extension))
  }
  if (styleByWs.website.length) {
    all.push(...collectStylelintFindings(join(ROOT, 'website'), styleByWs.website))
  }
  if (styleByWs.root.length) {
    all.push(...collectStylelintFindings(ROOT, styleByWs.root))
  }
  return sortLintFindings(all)
}

const baseline = loadLintBaseline()
const current =
  onlyFiles.length > 0
    ? collectScoped(onlyFiles.map(f => toRepoRelative(join(ROOT, f))))
    : collectAllLintFindings()

const diff = diffLintFindings(current, baseline.entries)
console.log(formatLintDiffReport(diff))
console.log(
  `[lint:incremental] 基线 HEAD=${baseline.head} · 基线条数=${baseline.entries.length} · 当前=${current.length}`
)

if (diff.added.length > 0) {
  process.exit(1)
}
process.exit(0)
