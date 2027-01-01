#!/usr/bin/env bun
/**
 * D-DOCS-BATCH（警告级）：行为面文件有未交付改动时，检查兄弟仓 yiveno-docs 是否像「同批」。
 * 跨仓无法硬拦 → 只警告、exit 0；无 docs 仓 / 无行为改动 → 静默 skip。
 *
 * 同批判定（任一即过）：
 * 1) docs 工作区有未提交改动（同批 WIP）
 * 2) docs 在近 WINDOW_MS 内有 commit
 *
 * 调试负例：`--simulate-behavior=path` 假装该行为路径有改动。
 */
import { execSync, spawnSync } from 'node:child_process'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { hasDocsRepo, resolveDocsRepoRoot } from './lib/docs-repo.mjs'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const docsRoot = resolveDocsRepoRoot(root)
const WINDOW_MS = 4 * 60 * 60 * 1000

const simulateArg = process.argv.find(a => a.startsWith('--simulate-behavior='))
const simulateBehavior = simulateArg ? simulateArg.slice('--simulate-behavior='.length) : null

/** @param {string} file */
function isBehaviorPath(file) {
  const n = file.replaceAll('\\', '/')
  if (n.startsWith('extension/src/')) return true
  if (n.startsWith('extension/public/_locales/')) return true
  if (n === 'extension/public/manifest.json') return true
  if (n.startsWith('packages/design-tokens/')) return true
  if (n.startsWith('packages/types/')) return true
  if (n.startsWith('.cursor/rules/')) return true
  if (n.startsWith('docs/engineering/')) return true
  if (n === 'CHROMEWEBSTORE.md' || n === 'EDGEADDONS.md') return true
  if (n.startsWith('worker/src/')) return true
  return false
}

/**
 * @param {string[]} args
 * @param {string} [cwd]
 */
function gitLines(args, cwd = root) {
  const r = spawnSync('git', args, { cwd, encoding: 'utf8' })
  if (r.status !== 0) return []
  return (r.stdout || '')
    .split('\n')
    .map(s => s.trim())
    .filter(Boolean)
}

function collectBehaviorChanges() {
  if (simulateBehavior) return [simulateBehavior].filter(isBehaviorPath)
  const staged = gitLines(['diff', '--cached', '--name-only'])
  const unstaged = gitLines(['diff', '--name-only'])
  const untracked = gitLines(['ls-files', '--others', '--exclude-standard'])
  return [...new Set([...staged, ...unstaged, ...untracked])].filter(isBehaviorPath)
}

function docsHasDirty() {
  const out = execSync('git status --porcelain', { cwd: docsRoot, encoding: 'utf8' })
  return out.trim().length > 0
}

function docsHasRecentCommit() {
  const sinceSec = Math.floor((Date.now() - WINDOW_MS) / 1000)
  const lines = gitLines(['log', '--since', String(sinceSec), '--oneline', '-n', '5'], docsRoot)
  return lines.length > 0
}

if (!hasDocsRepo(docsRoot)) {
  console.log('ℹ️  docs-batch-sync: skip（未找到 yiveno-docs；跨仓警告不可用）')
  process.exit(0)
}

const behavior = collectBehaviorChanges()
if (behavior.length === 0) {
  console.log('ℹ️  docs-batch-sync: skip（无未交付行为面改动）')
  process.exit(0)
}

const dirty = docsHasDirty()
const recent = docsHasRecentCommit()
if (dirty || recent) {
  const why = dirty ? 'docs 工作区有未提交改动' : `docs 近 ${WINDOW_MS / 3600000}h 内有 commit`
  console.log(`✅ docs-batch-sync: 同批迹象（${why}；行为面 ${behavior.length} 文件）`)
  process.exit(0)
}

console.warn(
  '⚠️  docs-batch-sync: 行为面有未交付改动，但 yiveno-docs 无同批迹象（无 dirty、无近窗 commit）'
)
console.warn('   跨仓无法硬拦；若本批触及权威文档，请同交付改 yiveno-docs 并 commit。')
console.warn(`   行为面样例: ${behavior.slice(0, 8).join(', ')}${behavior.length > 8 ? ' …' : ''}`)
process.exit(0)
