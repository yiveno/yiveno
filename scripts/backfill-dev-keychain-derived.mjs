#!/usr/bin/env bun
/**
 * 将可由权威源推导的 dev 闭集键写入钥匙串（补齐「一个不落」；不读 production profile、不打印值）。
 */

import fs from 'node:fs'
import path from 'node:path'

import { DEV_KEYCHAIN_KEYS } from './env-manifest.mjs'
import {
  isDevKeychainEnabled,
  loadDevKeychainSecrets,
  writeDevKeychainSecret
} from './dev-secrets-keychain.mjs'
import { ensureYivenoKeychainReady } from './yiveno-keychain-bootstrap.mjs'

const repoRoot = path.resolve(import.meta.dirname, '..')
const wranglerPath = path.join(repoRoot, 'worker', 'wrangler.toml')

/** @param {string} raw @param {string} sectionHeader */
function parseWranglerVarsSection(raw, sectionHeader) {
  const escaped = sectionHeader.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&')
  const re = new RegExp(`${escaped}([\\s\\S]*?)(?=\\n\\[|\\n\\[\\[|$)`, 'u')
  const match = raw.match(re)
  if (!match) return {}
  /** @type {Record<string, string>} */
  const vars = {}
  for (const line of match[1].split(/\r?\n/u)) {
    const m = line.match(/^\s*([A-Z][A-Z0-9_]*)\s*=\s*"([^"]*)"/u)
    if (m) vars[m[1]] = m[2]
  }
  return vars
}

async function main() {
  if (!isDevKeychainEnabled()) {
    console.log('SKIP 非 macOS dev Keychain')
    process.exit(0)
  }
  const ready = ensureYivenoKeychainReady()
  if (!ready.ok) {
    console.log(`ERR ${ready.reason}`)
    process.exit(1)
  }

  const existing = loadDevKeychainSecrets()
  /** @type {Record<string, string>} */
  const toWrite = {}

  if (existing.SUPABASE_URL && !existing.VITE_SUPABASE_URL) {
    toWrite.VITE_SUPABASE_URL = existing.SUPABASE_URL
  }
  if (existing.SUPABASE_ANON_KEY && !existing.VITE_SUPABASE_ANON_KEY) {
    toWrite.VITE_SUPABASE_ANON_KEY = existing.SUPABASE_ANON_KEY
  }
  if (!existing.VITE_RUNTIME_ENV) {
    toWrite.VITE_RUNTIME_ENV = 'dev'
  }

  let topVars = {}
  try {
    const raw = fs.readFileSync(wranglerPath, 'utf8')
    topVars = parseWranglerVarsSection(raw, '[vars]')
  } catch {
    // wrangler 不可读时跳过桶名
  }
  if (topVars.MEDIA_R2_BUCKET_NAME && !existing.MEDIA_R2_BUCKET_NAME) {
    toWrite.MEDIA_R2_BUCKET_NAME = topVars.MEDIA_R2_BUCKET_NAME
  }

  const keyNames = Object.keys(toWrite)
    .filter(k => DEV_KEYCHAIN_KEYS.includes(k))
    .sort()
  if (!keyNames.length) {
    console.log('OK 无衍生键需补齐')
    process.exit(0)
  }

  const failed = []
  for (const key of keyNames) {
    const ok = writeDevKeychainSecret(key, toWrite[key])
    if (!ok) failed.push(key)
  }
  if (failed.length) {
    console.log(`ERR 写入失败（键名）: ${failed.join(', ')}`)
    process.exit(1)
  }
  console.log(`OK 已补齐钥匙串（键名）: ${keyNames.join(', ')}`)
}

await main()
