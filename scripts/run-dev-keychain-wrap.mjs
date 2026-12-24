#!/usr/bin/env bun
/**
 * 在子进程执行 shell 命令前注入 dev Keychain 环境（macOS）。
 * 用法: bun run-dev-keychain-wrap.mjs -- <shell 命令>
 */

import { spawnSync } from 'node:child_process'

import { prepareDevKeychainEnv } from './run-dev-keychain-inject.mjs'

// Bun 运行脚本时会吞掉单独的 `--`，故兼容纳参：有 `--` 取其後；否则取脚本路径之后的 argv。
const scriptIdx = process.argv.findIndex(a => a.endsWith('run-dev-keychain-wrap.mjs'))
const afterScript = scriptIdx >= 0 ? process.argv.slice(scriptIdx + 1) : process.argv.slice(2)
const dash = afterScript.indexOf('--')
const commandParts = dash >= 0 ? afterScript.slice(dash + 1) : afterScript
const command = commandParts.join(' ')
if (!command.trim()) {
  console.log('用法: bun ./scripts/run-dev-keychain-wrap.mjs [--] <命令>')
  process.exit(1)
}

const ready = prepareDevKeychainEnv()
if (!ready.ok) {
  console.log(`ERR ${ready.reason}`)
  process.exit(1)
}

const child = spawnSync(command, {
  shell: true,
  stdio: 'inherit',
  env: process.env
})
process.exit(child.status ?? 1)
