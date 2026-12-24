#!/usr/bin/env bun
/**
 * Knip 包装：固定 cwd=仓库根；extension prod-stub entry 从单清单注入（禁 knip.json 手写 stub）。
 */
import { spawnSync } from 'node:child_process'
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const baseConfigPath = join(repoRoot, 'knip.json')
const passthrough = process.argv.slice(2)

const base = JSON.parse(readFileSync(baseConfigPath, 'utf8'))

/** 从清单抽取 knipEntry（与 vite/prod-dev-stubs.manifest.ts 同步）。 */
const manifestPath = join(repoRoot, 'extension/vite/prod-dev-stubs.manifest.ts')
const manifestText = readFileSync(manifestPath, 'utf8')
const stubEntries = [...manifestText.matchAll(/knipEntry:\s*'([^']+)'/g)].map(m => m[1])
if (stubEntries.length === 0) {
  console.error('[run-knip] prod-dev-stubs.manifest 无 knipEntry')
  process.exit(1)
}

const ext = base.workspaces?.extension
if (!ext || !Array.isArray(ext.entry)) {
  console.error('[run-knip] knip.json extension.entry 缺失')
  process.exit(1)
}
const withoutStubs = ext.entry.filter(e => !String(e).includes('prod-stub'))
ext.entry = [...withoutStubs, ...stubEntries]

const tmpDir = mkdtempSync(join(tmpdir(), 'yiveno-knip-'))
const configPath = join(tmpDir, 'knip.json')
writeFileSync(configPath, `${JSON.stringify(base, null, 2)}\n`)

const result = spawnSync('bunx', ['knip', '-D', repoRoot, '--config', configPath, ...passthrough], {
  cwd: repoRoot,
  stdio: 'inherit',
  env: process.env
})

if (result.error) {
  console.error('[run-knip] 启动失败:', result.error.message)
  process.exit(1)
}

process.exit(result.status ?? 1)
