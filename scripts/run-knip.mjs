#!/usr/bin/env bun
/**
 * Knip 包装：无论从仓库根还是 workspace 子目录调用，都固定 cwd=仓库根 + 显式 knip.json。
 * 避免 `cd extension && bun run knip` 把子目录当成项目根，误报 92/407/263。
 */
import { spawnSync } from 'node:child_process'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const configPath = join(repoRoot, 'knip.json')
const passthrough = process.argv.slice(2)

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
