#!/usr/bin/env bun
/**
 * H-ARTIFACT：禁止把构建产物 / 商店 zip 提交进仓。
 * - 默认：查暂存区（pre-commit）
 * - `--tracked`：查已跟踪文件（CI / 本地复现）
 * 允许暂存为「删除」的路径（停止跟踪卫生动作）。
 */
import { execSync } from 'node:child_process'

const mode = process.argv.includes('--tracked') ? 'tracked' : 'staged'
const probeArg = process.argv.find(a => a.startsWith('--probe-paths='))
/** 负例/单测：不碰真实 index，直接喂路径列表（逗号分隔） */
const probePaths = probeArg
  ? probeArg
      .slice('--probe-paths='.length)
      .split(',')
      .map(s => s.trim())
      .filter(Boolean)
  : null

/** @param {string} file */
function isArtifactPath(file) {
  if (!file) return false
  const n = file.replaceAll('\\', '/')
  if (n === 'dist' || n.startsWith('dist/')) return true
  if (n === 'dist-prod' || n.startsWith('dist-prod/')) return true
  if (n === 'website/dist' || n.startsWith('website/dist/')) return true
  if (n === 'extension/dist' || n.startsWith('extension/dist/')) return true
  if (/\.zip$/i.test(n)) return true
  return false
}

function listStaged() {
  const out = execSync('git diff --cached --name-only -z', { encoding: 'utf8' })
  return out.split('\0').filter(Boolean)
}

function listStagedDeletions() {
  const out = execSync('git diff --cached --name-only --diff-filter=D -z', {
    encoding: 'utf8'
  })
  return new Set(out.split('\0').filter(Boolean))
}

function listTracked() {
  const out = execSync('git ls-files -z', { encoding: 'utf8' })
  return out.split('\0').filter(Boolean)
}

const files = probePaths ?? (mode === 'tracked' ? listTracked() : listStaged())
const deletions = !probePaths && mode === 'staged' ? listStagedDeletions() : new Set()
const offenders = []

for (const file of files) {
  if (deletions.has(file)) continue
  if (isArtifactPath(file)) offenders.push(file)
}

if (offenders.length > 0) {
  const scope = probePaths ? '探针路径' : mode === 'tracked' ? '已跟踪' : '暂存'
  console.error(`[check-no-artifact-commit] 拒绝${scope}构建产物 / zip：`)
  for (const f of offenders) console.error(`  - ${f}`)
  console.error(
    '产物由本机 build:watch / CI build-test 生成，勿 git add dist* / *.zip；商店包归维护者。'
  )
  process.exit(1)
}

console.log(
  `✅ check-no-artifact-commit ok（${probePaths ? 'probe' : mode} · 无 dist/dist-prod/website/dist/*.zip）`
)
