#!/usr/bin/env bun
/**
 * development env check：先注入 Keychain，再调用 dev-env check。
 */

import { spawnSync } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { prepareDevKeychainEnv } from './run-dev-keychain-inject.mjs'

const scriptDir = path.dirname(fileURLToPath(import.meta.url))
const repoRoot = path.resolve(scriptDir, '..')
const devEnvPath = path.join(repoRoot, 'scripts', 'dev-env.mjs')

const ready = prepareDevKeychainEnv()
if (!ready.ok) {
  console.log(`ERR ${ready.reason}`)
  process.exit(1)
}

const extra = process.argv.slice(2)
const result = spawnSync(
  'bun',
  ['--no-env-file', devEnvPath, 'check', '--profile=development', ...extra],
  { cwd: repoRoot, env: process.env, stdio: 'inherit' }
)
process.exit(result.status ?? 1)
