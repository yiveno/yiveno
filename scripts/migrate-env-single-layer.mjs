#!/usr/bin/env bun
/**
 * 单层 env 迁移：把 .env.shared.local 的键合并进 profile 源文件后归档 shared 层。
 * 永不打印 secret 值；只对账键名。
 */

import fs from 'node:fs/promises'
import path from 'node:path'
import { SUPABASE_PROFILE_KEYS } from './env-manifest.mjs'

const repoRoot = path.resolve(import.meta.dirname, '..')
const envSharedPath = path.join(repoRoot, '.env.shared.local')
const envDevelopmentPath = path.join(repoRoot, '.env.development.local')
const envProductionPath = path.join(repoRoot, '.env.production.local')
const archivedSharedPath = path.join(repoRoot, '.env.shared.local.migrated')

/** @param {string} text */
function parseEnv(text) {
  /** @type {Record<string, string>} */
  const result = {}
  for (const line of text.split(/\r?\n/u)) {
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

/** @param {string} filePath */
async function readEnvFile(filePath) {
  try {
    const raw = await fs.readFile(filePath, 'utf8')
    return parseEnv(raw)
  } catch {
    return {}
  }
}

/** @param {string} value */
function serializeValue(value) {
  return JSON.stringify(value ?? '')
}

/**
 * 在保留注释与空行的前提下追加缺失键。
 * @param {string} raw
 * @param {Record<string, string>} toAppend
 */
function appendMissingKeys(raw, toAppend) {
  const existing = parseEnv(raw)
  const keys = Object.keys(toAppend).filter(k => !existing[k])
  if (!keys.length) return { content: raw, added: [] }

  const block = [
    '',
    '# Migrated from .env.shared.local (env-single-layer)',
    ...keys.sort().map(k => `${k}=${serializeValue(toAppend[k])}`)
  ].join('\n')

  const suffix = raw.endsWith('\n') ? '' : '\n'
  return { content: `${raw}${suffix}${block}\n`, added: keys }
}

/**
 * @param {'development' | 'production'} profile
 * @param {Record<string, string>} shared
 */
async function mergeIntoProfile(profile, shared) {
  const filePath = profile === 'development' ? envDevelopmentPath : envProductionPath
  let raw = ''
  try {
    raw = await fs.readFile(filePath, 'utf8')
  } catch {
    raw = `# ${profile} profile secrets — see docs/ENVIRONMENT.md\n`
  }

  /** @type {Record<string, string>} */
  const toAppend = {}
  for (const [key, value] of Object.entries(shared)) {
    if (SUPABASE_PROFILE_KEYS.includes(key)) continue
    toAppend[key] = value
  }

  const { content, added } = appendMissingKeys(raw, toAppend)
  if (added.length) {
    await fs.mkdir(path.dirname(filePath), { recursive: true })
    await fs.writeFile(filePath, content, 'utf8')
    await fs.chmod(filePath, 0o600)
  }
  return added.sort()
}

async function main() {
  const sharedExists = await fs
    .access(envSharedPath)
    .then(() => true)
    .catch(() => false)

  if (!sharedExists) {
    console.log('OK no .env.shared.local; nothing to migrate')
    process.exit(0)
  }

  const shared = await readEnvFile(envSharedPath)
  const sharedKeys = Object.keys(shared).sort()
  if (!sharedKeys.length) {
    await fs.rename(envSharedPath, archivedSharedPath)
    console.log('OK archived empty .env.shared.local → .env.shared.local.migrated')
    process.exit(0)
  }

  const leaked = SUPABASE_PROFILE_KEYS.filter(key => Boolean(shared[key]))
  if (leaked.length) {
    console.log(
      `WARN skipping Supabase profile keys still in shared (move manually if needed): ${leaked.join(', ')}`
    )
  }

  const devAdded = await mergeIntoProfile('development', shared)
  const prodAdded = await mergeIntoProfile('production', shared)

  await fs.rename(envSharedPath, archivedSharedPath)

  console.log(`OK migrated shared keys: ${sharedKeys.join(', ')}`)
  console.log(
    `OK appended to .env.development.local: ${devAdded.length ? devAdded.join(', ') : '(none)'}`
  )
  console.log(
    `OK appended to .env.production.local: ${prodAdded.length ? prodAdded.join(', ') : '(none)'}`
  )
  console.log('OK archived .env.shared.local → .env.shared.local.migrated')
  console.log('Next: bun run env:sync:dev && bun run env:check:dev')
}

await main()
