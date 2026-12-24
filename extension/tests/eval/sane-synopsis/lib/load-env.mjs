/**
 * 离线探针环境：从 worker/.dev.vars 与仓根 .env*.local 注入 process.env（不覆盖已有）。
 * 仅 eval 用；禁止进生产路径。
 */

import { existsSync, readFileSync } from 'node:fs'
import { resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

import {
  applyDevKeychainToProcessEnv,
  isDevKeychainEnabled
} from '../../../../../scripts/dev-secrets-keychain.mjs'

const __dirname = dirname(fileURLToPath(import.meta.url))
export const repoRoot = resolve(__dirname, '../../../../../')

/**
 * @param {string} path
 */
function loadEnvFile(path) {
  if (!existsSync(path)) return
  for (const line of readFileSync(path, 'utf8').split('\n')) {
    const trimmed = line.trim()
    if (!trimmed || trimmed.startsWith('#')) continue
    const eq = trimmed.indexOf('=')
    if (eq <= 0) continue
    const key = trimmed.slice(0, eq).trim()
    let value = trimmed.slice(eq + 1).trim()
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1)
    }
    if (process.env[key] === undefined) process.env[key] = value
  }
}

export function loadProbeEnv() {
  for (const name of ['.env.development.local', '.env.local']) {
    loadEnvFile(resolve(repoRoot, name))
  }
  loadEnvFile(resolve(repoRoot, 'worker/.dev.vars'))
  if (isDevKeychainEnabled()) {
    applyDevKeychainToProcessEnv()
  }
}
