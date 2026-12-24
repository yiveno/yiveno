#!/usr/bin/env bun
/**
 * 在子进程执行 shell 命令前注入 dev Keychain 环境（macOS）。
 * 用法: bun run-dev-keychain-wrap.mjs -- <shell 命令>
 */

import { spawnSync } from 'node:child_process'

import { prepareDevKeychainEnv } from './run-dev-keychain-inject.mjs'

const dash = process.argv.indexOf('--')
const command = dash >= 0 ? process.argv.slice(dash + 1).join(' ') : ''
if (!command.trim()) {
  console.log('用法: bun ./scripts/run-dev-keychain-wrap.mjs -- <命令>')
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
