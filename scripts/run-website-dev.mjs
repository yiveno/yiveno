#!/usr/bin/env bun
/**
 * 官网 dev：Keychain 注入 → env sync/check（website）→ astro dev。
 */

import { spawnSync } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { prepareDevKeychainEnv } from './run-dev-keychain-inject.mjs'

const scriptDir = path.dirname(fileURLToPath(import.meta.url))
const repoRoot = path.resolve(scriptDir, '..')
const websiteDir = path.join(repoRoot, 'website')
const devEnvPath = path.join(repoRoot, 'scripts', 'dev-env.mjs')

const ready = prepareDevKeychainEnv()
if (!ready.ok) {
  console.log(`ERR ${ready.reason}`)
  process.exit(1)
}

const env = process.env
const baseArgs = ['--no-env-file', devEnvPath]

function runDevEnv(subcommand, extraArgs = []) {
  const result = spawnSync(
    'bun',
    [...baseArgs, subcommand, '--profile=development', '--target=website', '--quiet', ...extraArgs],
    { cwd: repoRoot, env, stdio: 'inherit' }
  )
  if (result.status !== 0) {
    process.exit(result.status ?? 1)
  }
}

runDevEnv('sync')
runDevEnv('check')

const astroArgs = process.argv.slice(2)
const astro = spawnSync('bunx', ['--bun', 'astro', 'dev', '--port', '3001', ...astroArgs], {
  cwd: websiteDir,
  env,
  stdio: 'inherit'
})
process.exit(astro.status ?? 1)
