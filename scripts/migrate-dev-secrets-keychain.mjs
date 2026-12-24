#!/usr/bin/env bun
/**
 * 将遗留明文 development 源（profile / shared.migrated / worker/.dev.vars）迁入专属钥匙串。
 * 可选 --purge-local：删已迁走的明文 profile 文件（永不打印值）。
 */

import fs from 'node:fs/promises'
import path from 'node:path'

import { DEV_KEYCHAIN_KEYS } from './env-manifest.mjs'
import { isDevKeychainEnabled, writeDevKeychainSecret } from './dev-secrets-keychain.mjs'

const repoRoot = path.resolve(import.meta.dirname, '..')
const envDevelopmentPath = path.join(repoRoot, '.env.development.local')
const envSharedMigratedPath = path.join(repoRoot, '.env.shared.local.migrated')
const envLegacyLocalPath = path.join(repoRoot, '.env.local')
const workerDevVarsPath = path.join(repoRoot, 'worker', '.dev.vars')

const purgeLocal = process.argv.includes('--purge-local')

/** @param {string} raw */
function parseEnv(raw) {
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
}

async function readFileOrEmpty(filePath) {
  try {
    return await fs.readFile(filePath, 'utf8')
  } catch {
    return ''
  }
}

async function pathExists(filePath) {
  try {
    await fs.access(filePath)
    return true
  } catch {
    return false
  }
}

async function main() {
  if (!isDevKeychainEnabled()) {
    console.log('ERR dev Keychain 仅 macOS；设 YIVENO_DEV_KEYCHAIN=0 可强制禁用')
    process.exit(1)
  }

  const sources = [
    { label: '.env.development.local', raw: await readFileOrEmpty(envDevelopmentPath) },
    { label: '.env.shared.local.migrated', raw: await readFileOrEmpty(envSharedMigratedPath) },
    { label: '.env.local', raw: await readFileOrEmpty(envLegacyLocalPath) },
    { label: 'worker/.dev.vars', raw: await readFileOrEmpty(workerDevVarsPath) }
  ]

  /** @type {Record<string, string>} */
  const merged = {}
  /** @type {Record<string, string[]>} */
  const provenance = {}

  for (const { label, raw } of sources) {
    const parsed = parseEnv(raw)
    for (const key of DEV_KEYCHAIN_KEYS) {
      if (parsed[key] && !merged[key]) {
        merged[key] = parsed[key]
        provenance[key] = provenance[key] || []
        provenance[key].push(label)
      }
    }
  }

  const keyNames = Object.keys(merged).sort()
  if (!keyNames.length) {
    console.log('OK 无明文闭集键可迁移（profile / shared.migrated / worker/.dev.vars）')
    if (purgeLocal) {
      await purgeDevelopmentLocalFiles()
    }
    process.exit(0)
  }

  const failed = []
  const migrated = []
  for (const key of keyNames) {
    const ok = writeDevKeychainSecret(key, merged[key])
    if (ok) migrated.push(key)
    else failed.push(key)
  }

  if (failed.length) {
    console.log(`ERR Keychain 写入失败（键名）: ${failed.join(', ')}`)
    process.exit(1)
  }

  console.log(`OK 已迁入 Keychain（键名）: ${migrated.join(', ')}`)
  for (const key of migrated) {
    if (provenance[key]?.length) {
      console.log(`  - ${key} ← ${provenance[key].join(', ')}`)
    }
  }

  if (purgeLocal) {
    await purgeDevelopmentLocalFiles()
  } else {
    console.log('Next: bun run env:keychain:migrate -- --purge-local  # 迁入后删明文 profile')
    console.log('Next: bun run env:sync:dev && 重启 worker / website dev')
  }
}

async function purgeDevelopmentLocalFiles() {
  /** @type {string[]} */
  const removed = []
  for (const filePath of [envDevelopmentPath, envSharedMigratedPath, envLegacyLocalPath]) {
    if (await pathExists(filePath)) {
      await fs.unlink(filePath)
      removed.push(path.relative(repoRoot, filePath))
    }
  }
  if (removed.length) {
    console.log(`OK 已删除明文 development 源: ${removed.join(', ')}`)
  }
}

await main()
