#!/usr/bin/env bun
/**
 * Worker 本地开发：Keychain → process.env → env sync（可选键）→ 合并闭集进 .dev.vars → wrangler dev。
 */

import { readFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { DEV_KEYCHAIN_KEYS, WORKER_KEYS } from './env-manifest.mjs'
import { materializeWorkerWranglerDevVars } from './materialize-worker-wrangler-dev-vars.mjs'
import {
  formatDevKeychainMissingMessage,
  isDevKeychainEnabled,
  loadDevKeychainSecrets
} from './dev-secrets-keychain.mjs'
import { prepareDevKeychainEnv } from './run-dev-keychain-inject.mjs'

const scriptDir = path.dirname(fileURLToPath(import.meta.url))
const repoRoot = path.resolve(scriptDir, '..')
const workerDir = path.join(repoRoot, 'worker')
const devEnvPath = path.join(repoRoot, 'scripts', 'dev-env.mjs')
const useLocal = process.argv.includes('--local')

const REQUIRED_WORKER_KEYS = ['SUPABASE_URL', 'SUPABASE_ANON_KEY', 'SUPABASE_SERVICE_ROLE_KEY']

if (isDevKeychainEnabled()) {
  const ready = prepareDevKeychainEnv()
  if (!ready.ok) {
    console.log(`ERR ${ready.reason}`)
    process.exit(1)
  }
}

const keychainEnv = isDevKeychainEnabled() ? loadDevKeychainSecrets() : {}
if (isDevKeychainEnabled()) {
  for (const key of DEV_KEYCHAIN_KEYS) {
    const value = keychainEnv[key]
    if (value?.trim()) process.env[key] = value.trim()
  }
}

/** wrangler 绑定用：WORKER_KEYS 闭集（含 Keychain 机密）。 */
const merged = { ...pickProcessEnvForRequired(), ...keychainEnv }
for (const key of WORKER_KEYS) {
  const value = merged[key]?.trim() || process.env[key]?.trim()
  if (value) merged[key] = value
}

function pickProcessEnvForRequired() {
  /** @type {Record<string, string>} */
  const out = {}
  for (const key of REQUIRED_WORKER_KEYS) {
    const v = process.env[key]
    if (typeof v === 'string' && v.trim()) out[key] = v.trim()
  }
  return out
}

const missingRequired = REQUIRED_WORKER_KEYS.filter(key => !merged[key]?.trim())
if (missingRequired.length) {
  console.log(formatDevKeychainMissingMessage(missingRequired))
  process.exit(1)
}

const sync = spawnSync(
  'bun',
  ['--no-env-file', devEnvPath, 'sync', '--profile=development', '--target=worker', '--quiet'],
  { cwd: repoRoot, env: process.env, stdio: 'inherit' }
)
if (sync.status !== 0) {
  process.exit(sync.status ?? 1)
}

const materialized = materializeWorkerWranglerDevVars(merged)
if (materialized.wrote) {
  console.log(`OK worker/.dev.vars 已合并 wrangler 闭集键：${materialized.addedKeys.join(', ')}`)
}

function readWranglerTopLevelStringVar(varName) {
  try {
    const text = readFileSync(path.join(workerDir, 'wrangler.toml'), 'utf8')
    const re = new RegExp(`^\\s*${varName}\\s*=\\s*"([^"]+)"`, 'm')
    return text.match(re)?.[1]?.trim() ?? ''
  } catch {
    return ''
  }
}

const aiProvider = readWranglerTopLevelStringVar('AI_PROVIDER') || 'deepinfra'
if (aiProvider === 'deepinfra' && !merged.DEEPINFRA_API_KEY?.trim()) {
  console.log(
    'ERR AI_PROVIDER=deepinfra 但 DEEPINFRA_API_KEY 未注入。' +
      '钥匙串：bun run env:keychain:set -- DEEPINFRA_API_KEY；' +
      '合并进 worker/.dev.vars 后须重启 worker（watch 三进程或 mprocs worker 窗）。'
  )
  process.exit(1)
}

function restoreWorkerDevVarsAfterDev() {
  spawnSync(
    'bun',
    ['--no-env-file', devEnvPath, 'sync', '--profile=development', '--target=worker', '--quiet'],
    { cwd: repoRoot, env: process.env, stdio: 'inherit' }
  )
}

const wranglerBin = path.join(repoRoot, 'node_modules', '.bin', 'wrangler')
const wranglerArgs = ['dev', '--port', '8787', ...(useLocal ? ['--local'] : [])]
/** eval / Workers AI Read 用；注入后会盖掉 wrangler OAuth，remote proxy edge-preview 报 No access。 */
const wranglerEnv = {
  ...process.env,
  NODE_EXTRA_CA_CERTS: process.env.NODE_EXTRA_CA_CERTS || '/etc/ssl/cert.pem'
}
delete wranglerEnv.CLOUDFLARE_API_TOKEN
let wranglerExit = 1
try {
  const wrangler = spawnSync(wranglerBin, wranglerArgs, {
    cwd: workerDir,
    env: wranglerEnv,
    stdio: 'inherit'
  })
  wranglerExit = wrangler.status ?? 1
} finally {
  restoreWorkerDevVarsAfterDev()
}
process.exit(wranglerExit)
