#!/usr/bin/env bun
/**
 * Worker 本地开发：Keychain → process.env 注入 → env sync（.dev.vars 不含机密）→ wrangler dev。
 */

import { spawnSync } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { DEV_KEYCHAIN_SECRET_KEYS } from './env-manifest.mjs'
import {
  formatDevKeychainMissingMessage,
  isDevKeychainEnabled,
  loadDevKeychainSecrets
} from './dev-secrets-keychain.mjs'
import { ensureYivenoKeychainReady } from './yiveno-keychain-bootstrap.mjs'

const scriptDir = path.dirname(fileURLToPath(import.meta.url))
const repoRoot = path.resolve(scriptDir, '..')
const workerDir = path.join(repoRoot, 'worker')
const devEnvPath = path.join(repoRoot, 'scripts', 'dev-env.mjs')
const useLocal = process.argv.includes('--local')

const REQUIRED_WORKER_KEYS = ['SUPABASE_URL', 'SUPABASE_ANON_KEY', 'SUPABASE_SERVICE_ROLE_KEY']

/** @param {string} filePath */
async function readEnvFile(filePath) {
  try {
    const raw = await Bun.file(filePath).text()
    /** @type {Record<string, string>} */
    const result = {}
    for (const line of raw.split(/\r?\n/u)) {
      const trimmed = line.trim()
      if (!trimmed || trimmed.startsWith('#')) continue
      const index = trimmed.indexOf('=')
      if (index < 0) continue
      const key = trimmed.slice(0, index).trim()
      const value = trimmed.slice(index + 1).trim()
      if (value) result[key] = value
    }
    return result
  } catch {
    return {}
  }
}

if (isDevKeychainEnabled()) {
  const ready = ensureYivenoKeychainReady()
  if (!ready.ok) {
    console.log(`ERR ${ready.reason}`)
    process.exit(1)
  }
}

const profileEnv = await readEnvFile(path.join(repoRoot, '.env.development.local'))
const keychainEnv = isDevKeychainEnabled() ? loadDevKeychainSecrets() : {}
if (isDevKeychainEnabled()) {
  for (const key of DEV_KEYCHAIN_SECRET_KEYS) {
    const value = keychainEnv[key] ?? profileEnv[key]
    if (value?.trim()) process.env[key] = value.trim()
  }
}
const merged = { ...profileEnv, ...keychainEnv, ...pickProcessEnvForRequired() }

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

const wranglerBin = path.join(repoRoot, 'node_modules', '.bin', 'wrangler')
const wranglerArgs = ['dev', '--port', '8787', ...(useLocal ? ['--local'] : [])]
const wrangler = spawnSync(wranglerBin, wranglerArgs, {
  cwd: workerDir,
  env: {
    ...process.env,
    NODE_EXTRA_CA_CERTS: process.env.NODE_EXTRA_CA_CERTS || '/etc/ssl/cert.pem'
  },
  stdio: 'inherit'
})
process.exit(wrangler.status ?? 1)
