/**
 * wrangler dev 只读 worker/.dev.vars（不转发父进程 process.env）。
 * Keychain 闭集经 env sync 故意不落盘 → 启动 dev 前合并进 .dev.vars（0600）。
 */

import { readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { WORKER_KEYS } from './env-manifest.mjs'

const scriptDir = path.dirname(fileURLToPath(import.meta.url))
const repoRoot = path.resolve(scriptDir, '..')
function resolveWorkerDevVarsPath() {
  const override = process.env.YIVENO_WORKER_DEV_VARS_PATH?.trim()
  if (override) return override
  return path.join(repoRoot, 'worker', '.dev.vars')
}

/** 与 dev-env.mjs 一致：特殊字符走 JSON 字符串。 */
function serializeValue(value) {
  return JSON.stringify(value ?? '')
}

function parseEnvKeys(text) {
  /** @type {Set<string>} */
  const keys = new Set()
  for (const line of text.split('\n')) {
    const trimmed = line.trim()
    if (!trimmed || trimmed.startsWith('#')) continue
    const idx = trimmed.indexOf('=')
    if (idx <= 0) continue
    keys.add(trimmed.slice(0, idx))
  }
  return keys
}

/**
 * 在 sync 产物（多为 WORKER_OPTIONAL_KEYS）上追加 WORKER_KEYS 闭集，供 wrangler 绑定。
 * @param {Record<string, string>} secrets 已合并 Keychain / process.env，禁止 log 值
 */
export function materializeWorkerWranglerDevVars(secrets) {
  const workerDevVarsPath = resolveWorkerDevVarsPath()
  const base = readFileSync(workerDevVarsPath, 'utf8')
  const present = parseEnvKeys(base)
  const additions = []
  for (const key of WORKER_KEYS) {
    if (present.has(key)) continue
    const value = secrets[key]?.trim()
    if (!value) continue
    additions.push(`${key}=${serializeValue(value)}`)
  }
  if (!additions.length) {
    return { wrote: false, addedKeys: [] }
  }
  const body = [base.trimEnd(), ...additions].filter(Boolean).join('\n') + '\n'
  writeFileSync(workerDevVarsPath, body, { mode: 0o600 })
  return { wrote: true, addedKeys: additions.map(line => line.split('=')[0]) }
}
