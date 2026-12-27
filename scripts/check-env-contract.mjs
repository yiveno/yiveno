#!/usr/bin/env bun
/**
 * 环境契约自洽检查（表 / wrangler / Worker 声明键 / 文档标记表 / .env.example）。
 * 永不打印 secret 值。
 *
 * 用法：
 *   bun run env:contract:check
 *   bun run env:docs:sync   → 本脚本 --write-docs
 */

import fs from 'node:fs'
import path from 'node:path'
import {
  SHARED_OPTIONAL_KEYS,
  EXTENSION_KEYS,
  WORKER_KEYS,
  WEBSITE_KEYS,
  LEGACY_SHARED_FALLBACK_KEYS,
  LEGACY_PROFILE_KEYS,
  SUPABASE_PROFILE_KEYS,
  WORKER_OPTIONAL_KEYS,
  WORKER_BINDINGS,
  LEGACY_ENV_KEYS,
  WRANGLER_VAR_DIFF_ALLOWLIST,
  CRITICAL_WRANGLER_EQUAL_KEYS,
  KEY_META,
  EXAMPLE_SOURCE_KEYS,
  DEV_KEYCHAIN_KEYS,
  WRANGLER_PUBLIC_AUTHORITY_KEYS
} from './env-manifest.mjs'
import { hasWrappedQuotes, isPublishableAnonKey } from './env-publishable-authority.mjs'
import { isDevKeychainEnabled, loadDevKeychainSecrets } from './dev-secrets-keychain.mjs'

const repoRoot = path.resolve(import.meta.dirname, '..')
const docsEnvPath = path.join(repoRoot, 'docs', 'ENVIRONMENT.md')
const exampleEnvPath = path.join(repoRoot, '.env.example')
const envTsPath = path.join(repoRoot, 'worker', 'src', 'types', 'env.ts')
const workerConfigDtsPath = path.join(repoRoot, 'worker', 'worker-configuration.d.ts')
const defaultWranglerPath = path.join(repoRoot, 'worker', 'wrangler.toml')
const envSharedPath = path.join(repoRoot, '.env.shared.local')
const envDevelopmentPath = path.join(repoRoot, '.env.development.local')
const envProductionPath = path.join(repoRoot, '.env.production.local')

const MARKER_START = '<!-- env-manifest:start -->'
const MARKER_END = '<!-- env-manifest:end -->'

const writeDocs = process.argv.includes('--write-docs')

/** @type {string[]} */
const errors = []
/** @type {string[]} */
const notes = []

function fail(message) {
  errors.push(message)
}

/**
 * @param {readonly string[]} keys
 * @param {string} label
 */
function assertNoDupes(keys, label) {
  const seen = new Set()
  const dupes = []
  for (const key of keys) {
    if (seen.has(key)) dupes.push(key)
    seen.add(key)
  }
  if (dupes.length) fail(`${label} has duplicate keys: ${dupes.join(', ')}`)
}

function checkTableSelfConsistency() {
  assertNoDupes(SHARED_OPTIONAL_KEYS, 'SHARED_OPTIONAL_KEYS')
  assertNoDupes(EXTENSION_KEYS, 'EXTENSION_KEYS')
  assertNoDupes(WORKER_KEYS, 'WORKER_KEYS')
  assertNoDupes(WORKER_OPTIONAL_KEYS, 'WORKER_OPTIONAL_KEYS')
  assertNoDupes(LEGACY_SHARED_FALLBACK_KEYS, 'LEGACY_SHARED_FALLBACK_KEYS')
  assertNoDupes(LEGACY_PROFILE_KEYS.development, 'LEGACY_PROFILE_KEYS.development')
  assertNoDupes(LEGACY_PROFILE_KEYS.production, 'LEGACY_PROFILE_KEYS.production')
  assertNoDupes(
    WEBSITE_KEYS.map(([t]) => t),
    'WEBSITE_KEYS targets'
  )

  for (const key of EXTENSION_KEYS) {
    if (!key.startsWith('VITE_')) fail(`EXTENSION_KEYS entry must be VITE_*: ${key}`)
  }

  const websiteTargets = WEBSITE_KEYS.map(([t]) => t)
  for (const key of websiteTargets) {
    if (!key.startsWith('PUBLIC_')) fail(`WEBSITE_KEYS target must be PUBLIC_*: ${key}`)
  }

  for (const key of WORKER_KEYS) {
    if (key.startsWith('PUBLIC_') || key.startsWith('VITE_')) {
      fail(`WORKER_KEYS must not use PUBLIC_/VITE_ prefix: ${key}`)
    }
  }
}

/**
 * @param {string} raw
 * @param {string} sectionHeader
 * @returns {Record<string, string> | null}
 */
function parseWranglerVarsSection(raw, sectionHeader) {
  const escaped = sectionHeader.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&')
  const re = new RegExp(`${escaped}([\\s\\S]*?)(?=\\n\\[|\\n\\[\\[|$)`, 'u')
  const match = raw.match(re)
  if (!match) return null
  /** @type {Record<string, string>} */
  const vars = {}
  for (const line of match[1].split(/\r?\n/u)) {
    const m = line.match(/^\s*([A-Z][A-Z0-9_]*)\s*=\s*"([^"]*)"/u)
    if (m) vars[m[1]] = m[2]
  }
  return vars
}

function checkWranglerDualSets() {
  const wranglerPath = process.env.ENV_CONTRACT_WRANGLER_PATH
    ? path.resolve(process.env.ENV_CONTRACT_WRANGLER_PATH)
    : defaultWranglerPath

  let raw
  try {
    raw = fs.readFileSync(wranglerPath, 'utf8')
  } catch (error) {
    fail(`wrangler.toml read failed: ${error instanceof Error ? error.message : String(error)}`)
    return
  }

  const topVars = parseWranglerVarsSection(raw, '[vars]')
  const prodVars = parseWranglerVarsSection(raw, '[env.production.vars]')
  if (!topVars) {
    fail('wrangler missing [vars]')
    return
  }
  if (!prodVars) {
    fail('wrangler missing [env.production.vars]')
    return
  }

  const topKeys = new Set(Object.keys(topVars))
  const prodKeys = new Set(Object.keys(prodVars))
  const productionOnlyAllow = new Set(WRANGLER_VAR_DIFF_ALLOWLIST.productionOnly)
  const valueDiffAllow = new Set(WRANGLER_VAR_DIFF_ALLOWLIST.valueDiffs)

  const onlyInProd = [...prodKeys].filter(k => !topKeys.has(k))
  const onlyInTop = [...topKeys].filter(k => !prodKeys.has(k))

  for (const key of onlyInProd) {
    if (!productionOnlyAllow.has(key)) {
      fail(`wrangler production-only var not allowlisted: ${key}`)
    }
  }
  for (const key of onlyInTop) {
    fail(`wrangler top-only var missing in production: ${key}`)
  }

  for (const key of [...topKeys].filter(k => prodKeys.has(k))) {
    if (topVars[key] === prodVars[key]) continue
    if (valueDiffAllow.has(key)) continue
    if (CRITICAL_WRANGLER_EQUAL_KEYS.includes(key)) {
      fail(`CRITICAL_WRANGLER_EQUAL_KEYS value mismatch: ${key}`)
      continue
    }
    fail(`wrangler var value differs (not allowlisted): ${key}`)
  }

  for (const key of CRITICAL_WRANGLER_EQUAL_KEYS) {
    if (!topKeys.has(key) || !prodKeys.has(key)) {
      fail(`CRITICAL_WRANGLER_EQUAL_KEYS missing in dual sets: ${key}`)
      continue
    }
    if (topVars[key] !== prodVars[key]) {
      fail(`CRITICAL_WRANGLER_EQUAL_KEYS value mismatch: ${key}`)
    }
  }

  // 供声明键检查复用（顶层 ∪ production，含 productionOnly allowlist 键）
  checkWranglerDualSets._wranglerVarKeys = new Set([...topKeys, ...prodKeys])
  checkWranglerDualSets._topVars = topVars
  checkWranglerDualSets._prodVars = prodVars
}

/**
 * 解析本地 .env 源文件（只取键值；调用方勿打印 secret）。
 * @param {string} filePath
 * @returns {Record<string, string>}
 */
function readLocalEnvFile(filePath) {
  if (!fs.existsSync(filePath)) return {}
  /** @type {Record<string, string>} */
  const result = {}
  for (const line of fs.readFileSync(filePath, 'utf8').split(/\r?\n/u)) {
    const trimmed = line.trim()
    if (!trimmed || trimmed.startsWith('#')) continue
    const index = trimmed.indexOf('=')
    if (index < 0) continue
    const key = trimmed.slice(0, index).trim()
    let value = trimmed.slice(index + 1).trim()
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1)
    }
    result[key] = value
  }
  return result
}

/**
 * shared 不得残留 Supabase 三键；URL 本地源与 wrangler 对齐；anon/sitekey 以 wrangler 为唯一权威。
 * 无本地源文件时跳过 URL 对拍（CI / 无密钥机器）。
 */
function checkSupabaseProfileSplit() {
  for (const key of SUPABASE_PROFILE_KEYS) {
    if (LEGACY_SHARED_FALLBACK_KEYS.includes(key)) {
      fail(`LEGACY_SHARED_FALLBACK_KEYS must not include ${key} (profile-only)`)
    }
    if (!LEGACY_PROFILE_KEYS.development.includes(key)) {
      fail(`LEGACY_PROFILE_KEYS.development must include ${key}`)
    }
    if (!LEGACY_PROFILE_KEYS.production.includes(key)) {
      fail(`LEGACY_PROFILE_KEYS.production must include ${key}`)
    }
  }

  for (const key of WRANGLER_PUBLIC_AUTHORITY_KEYS) {
    if (DEV_KEYCHAIN_KEYS.includes(key)) {
      fail(`DEV_KEYCHAIN_KEYS must not include wrangler-public authority key: ${key}`)
    }
  }

  if (fs.existsSync(envSharedPath)) {
    fail(
      '.env.shared.local is retired (env-single-layer); run bun run env:migrate:single-layer or remove the file'
    )
  }

  /** @type {Record<string, string> | undefined} */
  const topVars = checkWranglerDualSets._topVars
  /** @type {Record<string, string> | undefined} */
  const prodVars = checkWranglerDualSets._prodVars
  if (!topVars || !prodVars) return

  for (const [label, vars] of [
    ['[vars]', topVars],
    ['[env.production.vars]', prodVars]
  ]) {
    const anon = (vars.SUPABASE_ANON_KEY || '').trim()
    if (!anon) fail(`wrangler ${label} missing SUPABASE_ANON_KEY`)
    else if (!isPublishableAnonKey(anon)) {
      fail(`wrangler ${label} SUPABASE_ANON_KEY must start with sb_publishable_`)
    }
    const siteKey = (vars.TURNSTILE_SITE_KEY || '').trim()
    if (!siteKey) fail(`wrangler ${label} missing TURNSTILE_SITE_KEY`)
    else if (hasWrappedQuotes(siteKey)) {
      fail(`wrangler ${label} TURNSTILE_SITE_KEY must not be wrapped in quotes`)
    }
  }

  const development = {
    ...readLocalEnvFile(envDevelopmentPath),
    ...(isDevKeychainEnabled() ? loadDevKeychainSecrets() : {})
  }
  const production = readLocalEnvFile(envProductionPath)
  const hasDevUrl = Boolean((development.SUPABASE_URL || '').trim())
  const hasProdUrl = Boolean((production.SUPABASE_URL || '').trim())

  if (!hasDevUrl && !hasProdUrl) {
    notes.push('skip Supabase URL profile↔wrangler checks (no local SUPABASE_URL)')
  }

  if (hasDevUrl) {
    if ((development.SUPABASE_URL || '').trim() !== (topVars.SUPABASE_URL || '').trim()) {
      fail('SUPABASE_URL: development profile (Keychain / legacy) must equal wrangler [vars]')
    }
  } else {
    notes.push('skip development SUPABASE_URL↔wrangler check (profile URL missing)')
  }

  if (hasProdUrl) {
    if ((production.SUPABASE_URL || '').trim() !== (prodVars.SUPABASE_URL || '').trim()) {
      fail('SUPABASE_URL: .env.production.local must equal wrangler [env.production.vars]')
    }
    // 生产文件若仍残留 anon，须与 wrangler 一致（权威仍是 toml）
    const fileAnon = (production.SUPABASE_ANON_KEY || '').trim()
    if (fileAnon && fileAnon !== (prodVars.SUPABASE_ANON_KEY || '').trim()) {
      fail(
        'SUPABASE_ANON_KEY: stale .env.production.local does not match wrangler (toml is authority)'
      )
    }
  } else {
    notes.push('skip production SUPABASE_URL↔wrangler check (profile URL missing)')
  }

  if (hasDevUrl && hasProdUrl) {
    if ((development.SUPABASE_URL || '').trim() === (production.SUPABASE_URL || '').trim()) {
      fail('SUPABASE_URL must differ between development and production profiles')
    }
  }

  if (
    (topVars.SUPABASE_URL || '').trim() &&
    (prodVars.SUPABASE_URL || '').trim() &&
    (topVars.SUPABASE_URL || '').trim() === (prodVars.SUPABASE_URL || '').trim()
  ) {
    fail('wrangler SUPABASE_URL must differ between [vars] and [env.production.vars]')
  }
}

/**
 * 仅从指定 interface / type 体中提取 UPPER_SNAKE 属性名（避免扫到 WebSocket 等噪音）。
 * @param {string} text
 * @param {RegExp[]} blockPatterns
 * @returns {string[]}
 */
function extractEnvKeyNamesFromBlocks(text, blockPatterns) {
  /** @type {string[]} */
  const keys = []
  for (const blockRe of blockPatterns) {
    const blockMatch = text.match(blockRe)
    if (!blockMatch) continue
    const body = blockMatch[1] || ''
    const re = /^\s*(?:readonly\s+)?([A-Z][A-Z0-9_]*)\??\s*:/gmu
    let m
    while ((m = re.exec(body)) !== null) {
      keys.push(m[1])
    }
  }
  return [...new Set(keys)]
}

/**
 * 抽取 env.ts 中 `export type Env = …` 交叉类型内联体属性。
 * @param {string} text
 */
function extractEnvTsKeys(text) {
  return extractEnvKeyNamesFromBlocks(text, [
    /export\s+type\s+Env\s*=\s*[\s\S]*?&\s*\{([\s\S]*?)\n\}/u
  ])
}

/**
 * worker-configuration.d.ts：仅 Env / ProductionEnv / __BaseEnv_Env。
 * @param {string} text
 */
function extractWorkerConfigKeys(text) {
  return extractEnvKeyNamesFromBlocks(text, [
    /interface\s+__BaseEnv_Env\s*\{([\s\S]*?)\n\}/u,
    /interface\s+ProductionEnv\s*\{([\s\S]*?)\n\}/u,
    /interface\s+Env\s+(?:extends\s+[^{]+)?\{([\s\S]*?)\n\}/u
  ])
}

function checkWorkerDeclaredKeys() {
  const wranglerVarKeys = checkWranglerDualSets._wranglerVarKeys || new Set()

  let envTsText
  try {
    envTsText = fs.readFileSync(envTsPath, 'utf8')
  } catch (error) {
    fail(`env.ts read failed: ${error instanceof Error ? error.message : String(error)}`)
    return
  }

  /** @type {Set<string>} */
  const declared = new Set(extractEnvTsKeys(envTsText))

  if (fs.existsSync(workerConfigDtsPath)) {
    const dts = fs.readFileSync(workerConfigDtsPath, 'utf8')
    for (const key of extractWorkerConfigKeys(dts)) declared.add(key)
  } else {
    notes.push('skip worker-configuration.d.ts (file missing)')
  }

  const allowedDeclared = new Set([
    ...WORKER_KEYS,
    ...WORKER_OPTIONAL_KEYS,
    ...LEGACY_ENV_KEYS,
    ...wranglerVarKeys,
    ...WORKER_BINDINGS,
    'NODE_ENV'
  ])

  const declaredExtra = [...declared].filter(k => !allowedDeclared.has(k)).sort()
  if (declaredExtra.length) {
    fail(`Worker declared keys not in allowed union: ${declaredExtra.join(', ')}`)
  }

  const requiredInDeclared = new Set([...WORKER_KEYS, ...WORKER_OPTIONAL_KEYS])
  const declaredOrWrangler = new Set([...declared, ...wranglerVarKeys])
  const missing = [...requiredInDeclared].filter(k => !declaredOrWrangler.has(k)).sort()
  if (missing.length) {
    fail(`WORKER_KEYS/OPTIONAL missing from declared∪wrangler vars: ${missing.join(', ')}`)
  }
}

function renderManifestTable() {
  const lines = ['| Key | Category | Targets | Authority |', '| --- | --- | --- | --- |']
  for (const row of KEY_META) {
    lines.push(`| \`${row.key}\` | ${row.category} | ${row.targets} | ${row.authority} |`)
  }
  return `${lines.join('\n')}\n`
}

/**
 * 解析 Markdown 表行为单元格（trim；忽略分隔行与列对齐空格）。
 * @param {string} line
 * @returns {string[] | null} 数据行单元格；分隔行返回 null；非表行返回 null
 */
function parseMarkdownTableRow(line) {
  const trimmed = line.trim()
  if (!trimmed.startsWith('|')) return null
  // 分隔行：| --- | --- |
  if (/^\|[\s|:\-]+\|$/u.test(trimmed)) return null
  const cells = trimmed
    .replace(/^\|/u, '')
    .replace(/\|$/u, '')
    .split('|')
    .map(cell => cell.trim())
  if (cells.length === 0 || cells.every(c => c === '')) return null
  return cells
}

/**
 * 从标记区内提取语义表行（表头 + 数据行，无分隔行）。
 * @param {string} inner
 * @returns {string[][]}
 */
function extractSemanticTableRows(inner) {
  /** @type {string[][]} */
  const rows = []
  for (const line of inner.split(/\r?\n/u)) {
    const cells = parseMarkdownTableRow(line)
    if (cells) rows.push(cells)
  }
  return rows
}

/**
 * KEY_META 生成表的语义行（表头 + 数据）。
 * @returns {string[][]}
 */
function expectedSemanticTableRows() {
  /** @type {string[][]} */
  const rows = [['Key', 'Category', 'Targets', 'Authority']]
  for (const row of KEY_META) {
    rows.push([`\`${row.key}\``, row.category, row.targets, row.authority])
  }
  return rows
}

/**
 * 逐单元格语义比对两表；不一致时 fail。
 * @param {string[][]} actual
 * @param {string[][]} expected
 */
function compareSemanticTables(actual, expected) {
  if (actual.length !== expected.length) {
    fail(
      `docs/ENVIRONMENT.md env-manifest table out of sync (run bun run env:docs:sync): row count ${actual.length} ≠ ${expected.length}`
    )
    return
  }
  for (let i = 0; i < expected.length; i++) {
    const a = actual[i]
    const e = expected[i]
    if (a.length !== e.length) {
      fail(
        `docs/ENVIRONMENT.md env-manifest table out of sync (run bun run env:docs:sync): row ${i} cell count ${a.length} ≠ ${e.length}`
      )
      return
    }
    for (let j = 0; j < e.length; j++) {
      if (a[j] !== e[j]) {
        fail(
          `docs/ENVIRONMENT.md env-manifest table out of sync (run bun run env:docs:sync): row ${i} col ${j}`
        )
        return
      }
    }
  }
}

function checkOrWriteDocsTable() {
  let text
  try {
    text = fs.readFileSync(docsEnvPath, 'utf8')
  } catch (error) {
    fail(`ENVIRONMENT.md read failed: ${error instanceof Error ? error.message : String(error)}`)
    return
  }

  if (!text.includes(MARKER_START) || !text.includes(MARKER_END)) {
    fail('docs/ENVIRONMENT.md missing env-manifest:start/end markers')
    return
  }

  const generated = renderManifestTable()
  const startIdx = text.indexOf(MARKER_START)
  const endIdx = text.indexOf(MARKER_END)
  if (startIdx < 0 || endIdx < 0 || endIdx <= startIdx) {
    fail('docs/ENVIRONMENT.md env-manifest markers malformed')
    return
  }

  const before = text.slice(0, startIdx + MARKER_START.length)
  const after = text.slice(endIdx)
  const currentInner = text.slice(startIdx + MARKER_START.length, endIdx)
  const expectedBlock = `\n\n${generated}\n`

  if (writeDocs) {
    const next = `${before}${expectedBlock}${after}`
    fs.writeFileSync(docsEnvPath, next, 'utf8')
    notes.push('wrote docs/ENVIRONMENT.md env-manifest table')
    return
  }

  compareSemanticTables(extractSemanticTableRows(currentInner), expectedSemanticTableRows())
}

function checkEnvExample() {
  if (!fs.existsSync(exampleEnvPath)) {
    fail('.env.example missing')
    return
  }
  const text = fs.readFileSync(exampleEnvPath, 'utf8')
  for (const key of EXAMPLE_SOURCE_KEYS) {
    const re = new RegExp(`^${key}=`, 'mu')
    if (!re.test(text)) fail(`.env.example missing KEY= line: ${key}`)
  }

  for (const needle of ['sb_secret_', 'whsec_', 'dodo_live_', 'dodo_test_']) {
    if (text.includes(needle)) {
      fail(`.env.example must not contain substring: ${needle}`)
    }
  }
}

/** DODO 环境：允许生产/开发值差，禁止回 CRITICAL 等值锁。 */
function checkDodoEnvironmentDiffPolicy() {
  if (CRITICAL_WRANGLER_EQUAL_KEYS.includes('DODO_PAYMENTS_ENVIRONMENT')) {
    fail('DODO_PAYMENTS_ENVIRONMENT must not be in CRITICAL_WRANGLER_EQUAL_KEYS')
  }
  if (!WRANGLER_VAR_DIFF_ALLOWLIST.valueDiffs.includes('DODO_PAYMENTS_ENVIRONMENT')) {
    fail('DODO_PAYMENTS_ENVIRONMENT must be in WRANGLER_VAR_DIFF_ALLOWLIST.valueDiffs')
  }
}

function main() {
  console.log(`Env contract check${writeDocs ? ' (--write-docs)' : ''}`)

  checkTableSelfConsistency()
  checkWranglerDualSets()
  checkDodoEnvironmentDiffPolicy()
  checkSupabaseProfileSplit()
  checkWorkerDeclaredKeys()
  checkOrWriteDocsTable()
  checkEnvExample()

  for (const note of notes) console.log(`NOTE ${note}`)

  if (errors.length) {
    for (const err of errors) console.log(`ERR ${err}`)
    process.exit(1)
  }

  console.log('OK env contract')
  process.exit(0)
}

main()
