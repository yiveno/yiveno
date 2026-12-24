/**
 * development 机密：macOS 专属钥匙串 yiveno.keychain-db（仅 darwin；production 不触碰）。
 * 永不记录或打印 secret 值。
 */

import { createHash } from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { userInfo } from 'node:os'

import { DEV_KEYCHAIN_SECRET_KEYS } from './env-manifest.mjs'
import { ensureYivenoKeychainReady } from './yiveno-keychain-bootstrap.mjs'
import { yivenoKeychainPath } from './yiveno-keychain-path.mjs'

export const DEV_KEYCHAIN_SERVICE_PREFIX = 'yiveno-dev'

const KEY_SET = new Set(DEV_KEYCHAIN_SECRET_KEYS)

/** @returns {boolean} */
export function isDevKeychainEnabled() {
  if (process.platform !== 'darwin') return false
  if (process.env.YIVENO_DEV_KEYCHAIN === '0') return false
  return true
}

/**
 * @param {string} key
 * @returns {boolean}
 */
export function isDevKeychainSecretKey(key) {
  return KEY_SET.has(key)
}

/**
 * @param {string} key
 */
export function devKeychainServiceName(key) {
  return `${DEV_KEYCHAIN_SERVICE_PREFIX}.${key}`
}

export function devKeychainAccount() {
  return userInfo().username
}

/** @returns {boolean} */
function ensureReadyOrThrow() {
  const ready = ensureYivenoKeychainReady()
  if (!ready.ok) {
    throw new Error(ready.reason)
  }
  return true
}

/**
 * @param {string} value
 */
function digestSecret(value) {
  return createHash('sha256').update(value, 'utf8').digest('hex')
}

/**
 * @param {string} key
 * @returns {string | null}
 */
export function readDevKeychainSecret(key) {
  if (!isDevKeychainSecretKey(key)) return null
  if (!isDevKeychainEnabled()) return null
  try {
    ensureReadyOrThrow()
  } catch {
    return null
  }
  const kc = yivenoKeychainPath()
  const result = spawnSync(
    'security',
    [
      'find-generic-password',
      '-k',
      kc,
      '-s',
      devKeychainServiceName(key),
      '-a',
      devKeychainAccount(),
      '-w'
    ],
    { encoding: 'utf8' }
  )
  if (result.status !== 0) return null
  const value = (result.stdout ?? '').replace(/\n$/u, '')
  return value.length ? value : null
}

/**
 * @param {string} key
 * @param {string} value
 * @returns {boolean}
 */
export function writeDevKeychainSecret(key, value) {
  if (!isDevKeychainSecretKey(key)) {
    throw new Error(`not a dev keychain key: ${key}`)
  }
  if (!value.trim()) {
    throw new Error(`empty value for ${key}`)
  }
  const ready = ensureYivenoKeychainReady()
  if (!ready.ok) {
    throw new Error(ready.reason)
  }
  const kc = yivenoKeychainPath()
  const service = devKeychainServiceName(key)
  const account = devKeychainAccount()
  spawnSync('security', ['delete-generic-password', '-k', kc, '-s', service, '-a', account], {
    stdio: 'ignore'
  })
  const add = spawnSync(
    'security',
    ['add-generic-password', '-k', kc, '-s', service, '-a', account, '-w', value, '-U'],
    { encoding: 'utf8' }
  )
  if (add.status !== 0) return false
  const readBack = readDevKeychainSecret(key)
  if (!readBack) return false
  return digestSecret(readBack) === digestSecret(value)
}

/**
 * @returns {Record<string, string>}
 */
export function loadDevKeychainSecrets() {
  if (!isDevKeychainEnabled()) return {}
  /** @type {Record<string, string>} */
  const out = {}
  for (const key of DEV_KEYCHAIN_SECRET_KEYS) {
    const value = readDevKeychainSecret(key)
    if (value) out[key] = value
  }
  return out
}

export function applyDevKeychainToProcessEnv() {
  if (!isDevKeychainEnabled()) return
  const fromKc = loadDevKeychainSecrets()
  for (const [key, value] of Object.entries(fromKc)) {
    process.env[key] = value
  }
}

/**
 * @returns {{ present: string[], absent: string[] }}
 */
export function listDevKeychainPresence() {
  if (!isDevKeychainEnabled()) {
    return { present: [], absent: [...DEV_KEYCHAIN_SECRET_KEYS] }
  }
  const present = []
  const absent = []
  for (const key of DEV_KEYCHAIN_SECRET_KEYS) {
    if (readDevKeychainSecret(key)) present.push(key)
    else absent.push(key)
  }
  return { present, absent }
}

/**
 * @param {'development' | 'production'} profile
 */
export function shouldOmitKeychainSecretsFromDevVars(profile) {
  return profile === 'development' && isDevKeychainEnabled()
}

/**
 * @param {string[]} missingKeys
 */
export function formatDevKeychainMissingMessage(missingKeys) {
  const lines = [
    'ERR dev Keychain 缺少下列键名（production 仍用 Cloudflare Worker secrets，不与此合并）：',
    ...missingKeys.map(k => `  - ${k}`),
    '补录（值不进日志）：bun run env:keychain:set -- <KEY>   # 从 stdin 读入',
    '自检键名：bun run env:keychain:list',
    '自 profile 明文迁入：bun run env:keychain:migrate',
    '专属集合：bun run env:keychain:bootstrap && bun run env:keychain:collect-migrate'
  ]
  return lines.join('\n')
}
