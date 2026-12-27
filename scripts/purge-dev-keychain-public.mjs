#!/usr/bin/env bun
/**
 * 从 development 专属钥匙串删除 wrangler 权威公开键残留。
 * 删前打印键名清单确认；真密钥键名一律不动；永不打印值。
 *
 * 用法：
 *   bun run env:keychain:purge-public           # dry-run：只列将删键名
 *   bun run env:keychain:purge-public -- --apply
 */

import { spawnSync } from 'node:child_process'

import { WRANGLER_PUBLIC_AUTHORITY_KEYS } from './env-manifest.mjs'
import {
  deleteDevKeychainSecret,
  devKeychainAccount,
  devKeychainServiceName,
  isDevKeychainEnabled,
  isDevKeychainKey
} from './dev-secrets-keychain.mjs'
import { ensureYivenoKeychainReady } from './yiveno-keychain-bootstrap.mjs'
import { yivenoKeychainPath } from './yiveno-keychain-path.mjs'

const apply = process.argv.includes('--apply')

/** 允许删除的公开键闭集（含历史别名）；禁止误伤真密钥。 */
const PURGE_PUBLIC_KEYS = Object.freeze(
  [
    ...WRANGLER_PUBLIC_AUTHORITY_KEYS,
    // 历史/别名残留（若曾写入钥匙串）
    'PUBLIC_SUPABASE_URL'
  ]
    .filter((key, index, arr) => arr.indexOf(key) === index)
    .sort()
)

function keyExistsInKeychain(key) {
  const kc = yivenoKeychainPath()
  const result = spawnSync(
    'security',
    ['find-generic-password', '-s', devKeychainServiceName(key), '-a', devKeychainAccount(), kc],
    { encoding: 'utf8', stdio: ['ignore', 'ignore', 'ignore'] }
  )
  return result.status === 0
}

async function main() {
  if (!isDevKeychainEnabled()) {
    console.log('SKIP 非 macOS 或 YIVENO_DEV_KEYCHAIN=0')
    process.exit(0)
  }

  const ready = ensureYivenoKeychainReady()
  if (!ready.ok) {
    console.log(`ERR ${ready.reason}`)
    process.exit(1)
  }

  // 安全门：清单内不得含仍属闭集的真密钥键
  const secretLeak = PURGE_PUBLIC_KEYS.filter(key => isDevKeychainKey(key))
  if (secretLeak.length) {
    console.log(`ERR purge list intersects DEV_KEYCHAIN_KEYS (abort): ${secretLeak.join(', ')}`)
    process.exit(1)
  }

  console.log('将删除的公开键名清单（仅公开值；真密钥不在此列）：')
  for (const key of PURGE_PUBLIC_KEYS) {
    console.log(`  - ${key}`)
  }

  /** @type {string[]} */
  const present = []
  for (const key of PURGE_PUBLIC_KEYS) {
    if (keyExistsInKeychain(key)) present.push(key)
  }

  if (!present.length) {
    console.log('OK 钥匙串无上述公开键残留')
    process.exit(0)
  }

  console.log(`钥匙串现有公开键残留（键名）: ${present.join(', ')}`)

  if (!apply) {
    console.log('dry-run：未删除。确认后执行: bun run env:keychain:purge-public -- --apply')
    process.exit(0)
  }

  /** @type {string[]} */
  const deleted = []
  /** @type {string[]} */
  const failed = []
  for (const key of present) {
    const result = deleteDevKeychainSecret(key)
    if (result === 'deleted' || result === 'absent') deleted.push(key)
    else failed.push(key)
  }

  if (failed.length) {
    console.log(`ERR 删除失败（键名）: ${failed.join(', ')}`)
    process.exit(1)
  }

  console.log(`OK 已删除公开键（键名）: ${deleted.join(', ')}`)
}

await main()
