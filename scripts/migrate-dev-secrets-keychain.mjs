#!/usr/bin/env bun
/**
 * 将 .env.development.local 中 dev Keychain 键写入 macOS Keychain，并从明文源剥离（只留注释占位）。
 * 永不打印 secret 值。
 */

import fs from 'node:fs/promises'
import path from 'node:path'

import { DEV_KEYCHAIN_SECRET_KEYS } from './env-manifest.mjs'
import {
  isDevKeychainEnabled,
  isDevKeychainSecretKey,
  writeDevKeychainSecret
} from './dev-secrets-keychain.mjs'

const repoRoot = path.resolve(import.meta.dirname, '..')
const envDevelopmentPath = path.join(repoRoot, '.env.development.local')
const workerDevVarsPath = path.join(repoRoot, 'worker', '.dev.vars')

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

/**
 * @param {string} raw
 * @param {Set<string>} migratedKeys
 */
function stripMigratedSecretsFromEnvFile(raw, migratedKeys) {
  const lines = raw.split(/\r?\n/u)
  const out = lines.map(line => {
    const trimmed = line.trim()
    if (!trimmed || trimmed.startsWith('#')) return line
    const index = trimmed.indexOf('=')
    if (index < 0) return line
    const key = trimmed.slice(0, index).trim()
    if (!migratedKeys.has(key)) return line
    return `# ${key} → macOS Keychain (bun run env:keychain:set -- ${key})`
  })
  const joined = out.join('\n')
  return joined.endsWith('\n') ? joined : `${joined}\n`
}

async function readFileOrEmpty(filePath) {
  try {
    return await fs.readFile(filePath, 'utf8')
  } catch {
    return ''
  }
}

async function main() {
  if (!isDevKeychainEnabled()) {
    console.log('ERR dev Keychain 仅 macOS；设 YIVENO_DEV_KEYCHAIN=0 可强制禁用')
    process.exit(1)
  }

  const devRaw = await readFileOrEmpty(envDevelopmentPath)
  const workerRaw = await readFileOrEmpty(workerDevVarsPath)
  const sources = [
    { label: '.env.development.local', raw: devRaw, path: envDevelopmentPath },
    { label: 'worker/.dev.vars', raw: workerRaw, path: null }
  ]

  const devEnv = parseEnv(devRaw)
  const workerEnv = parseEnv(workerRaw)
  /** @type {Record<string, string>} */
  const toMigrate = {}
  const sourceKeys = { development: [], workerDevVars: [] }

  for (const key of DEV_KEYCHAIN_SECRET_KEYS) {
    if (devEnv[key]) {
      toMigrate[key] = devEnv[key]
      sourceKeys.development.push(key)
    } else if (workerEnv[key]) {
      toMigrate[key] = workerEnv[key]
      sourceKeys.workerDevVars.push(key)
    }
  }

  const keyNames = Object.keys(toMigrate).sort()
  if (!keyNames.length) {
    console.log('OK 无明文 dev 机密可迁移（development.local / worker/.dev.vars）')
    process.exit(0)
  }

  const failed = []
  const migrated = new Set()
  for (const key of keyNames) {
    const ok = writeDevKeychainSecret(key, toMigrate[key])
    if (ok) migrated.add(key)
    else failed.push(key)
  }

  if (failed.length) {
    console.log(`ERR Keychain 写入失败（键名）: ${failed.join(', ')}`)
    process.exit(1)
  }

  if (sourceKeys.development.length) {
    const stripped = stripMigratedSecretsFromEnvFile(devRaw, migrated)
    await fs.writeFile(envDevelopmentPath, stripped, 'utf8')
    await fs.chmod(envDevelopmentPath, 0o600)
  }

  console.log(`OK 已迁入 Keychain（键名）: ${[...migrated].sort().join(', ')}`)
  if (sourceKeys.development.length) {
    console.log(`OK 已从 .env.development.local 剥离: ${sourceKeys.development.sort().join(', ')}`)
  }
  if (sourceKeys.workerDevVars.length) {
    console.log(
      `WARN 自 worker/.dev.vars 迁入（请 bun run env:sync:dev 重生不含机密的 .dev.vars）: ${sourceKeys.workerDevVars.sort().join(', ')}`
    )
  }
  console.log('Next: bun run env:sync:dev && 重启 worker dev:local')
}

await main()
