#!/usr/bin/env bun
/**
 * 环境同步 / 硬门检查。
 *
 * 调用方须使用 `bun --no-env-file`（见根 / website / extension / worker package.json），
 * 否则 Bun 会自动灌入 `.env.development.local` 等，经 process.env 合并后污染 production profile。
 * Pages 后台机密仍在 process.env，不受 --no-env-file 影响。
 *
 * 生成文件为纯输出：不从 worker/.dev.vars 回填源 env；手改生成产物会在下次 sync 被覆盖。
 * macOS development：闭集键只写专属钥匙串；production 仍用 `.env.production.local`。
 * 本地 Worker 调参写 worker/.dev.vars.local（仅 WORKER_OPTIONAL_KEYS）。
 */

import fs from 'node:fs/promises'
import path from 'node:path'
import {
  SHARED_OPTIONAL_KEYS,
  EXTENSION_KEYS,
  WORKER_KEYS,
  WEBSITE_KEYS,
  LEGACY_SHARED_FALLBACK_KEYS,
  LEGACY_PROFILE_KEYS,
  SUPABASE_PROFILE_KEYS,
  PROCESS_ENV_SOURCE_KEYS,
  WORKER_OPTIONAL_KEYS,
  PRODUCTION_SECRET_GROUPS,
  DEV_KEYCHAIN_KEYS,
  WRANGLER_PUBLIC_AUTHORITY_KEYS
} from './env-manifest.mjs'
import {
  applyWranglerPublicAuthority,
  collectPublishableFormatErrors,
  getRequiredKeysForTarget,
  isPublishableAnonKey
} from './env-publishable-authority.mjs'
import {
  isDevKeychainEnabled,
  loadDevKeychainSecrets,
  shouldOmitKeychainSecretsFromDevVars
} from './dev-secrets-keychain.mjs'
import { materializeWorkerWranglerDevVars } from './materialize-worker-wrangler-dev-vars.mjs'

const repoRoot = path.resolve(import.meta.dirname, '..')
/** @deprecated 单层迁移后不得再存在；存在则 env:check 失败 */
const envSharedPath = path.join(repoRoot, '.env.shared.local')
const envLegacyDevPath = path.join(repoRoot, '.env.local')
const envDevelopmentPath = path.join(repoRoot, '.env.development.local')
const envSharedMigratedPath = path.join(repoRoot, '.env.shared.local.migrated')
const envProductionPath = path.join(repoRoot, '.env.production.local')
const workerEnvPath = path.join(repoRoot, 'worker', '.dev.vars')
const workerEnvLocalPath = path.join(repoRoot, 'worker', '.dev.vars.local')
const websiteLegacyEnvPath = path.join(repoRoot, 'website', '.env')
const extensionRuntimeDir = path.join(repoRoot, '.env.runtime')
const wranglerTomlPath = path.join(repoRoot, 'worker', 'wrangler.toml')

/** website 生成目标按 profile 拆分（避免 production sync 污染 development 运行面） */
function getWebsiteEnvPath(profile) {
  return path.join(repoRoot, 'website', `.env.${profile}`)
}

const PROFILES = /** @type {const} */ (['development', 'production'])
const VALID_TARGETS = /** @type {const} */ (['all', 'extension', 'website', 'worker'])

const PROFILE_DEFAULTS = {
  development: {
    WEBSITE_URL: 'http://localhost:3001',
    VITE_WEBSITE_URL: 'http://localhost:3001',
    VITE_API_BASE_URL: 'http://localhost:8787',
    VITE_CLOUDFLARE_WORKER_URL: 'http://localhost:8787',
    PUBLIC_API_BASE_URL: 'http://localhost:8787',
    DODO_PAYMENTS_ENVIRONMENT: 'test_mode',
    VITE_RUNTIME_ENV: 'dev'
  },
  production: {
    WEBSITE_URL: 'https://yiveno.com',
    VITE_WEBSITE_URL: 'https://yiveno.com',
    VITE_API_BASE_URL: 'https://api.yiveno.com',
    VITE_CLOUDFLARE_WORKER_URL: 'https://api.yiveno.com',
    PUBLIC_API_BASE_URL: 'https://api.yiveno.com',
    VITE_RUNTIME_ENV: 'prod'
  }
}

const SOURCE_FILE_MAP = {
  development: envDevelopmentPath,
  production: envProductionPath
}

const WORKER_OPTIONAL_KEY_SET = new Set(WORKER_OPTIONAL_KEYS)
const WORKER_KEY_SET = new Set(WORKER_KEYS)

/**
 * 判定 Supabase key 角色（service_role 门仍认 JWT / sb_secret_；公开 anon 另须 sb_publishable_）。
 * @param {string | undefined} value
 * @returns {'publishable' | 'anon' | 'service_role' | 'invalid'}
 */
function classifySupabaseKeyRole(value) {
  const raw = typeof value === 'string' ? value.trim() : ''
  if (!raw) return 'invalid'
  if (raw.startsWith('sb_publishable_')) return 'publishable'
  if (raw.startsWith('sb_secret_')) return 'service_role'

  const parts = raw.split('.')
  if (parts.length !== 3) return 'invalid'

  try {
    let b64 = parts[1].replace(/-/gu, '+').replace(/_/gu, '/')
    while (b64.length % 4 !== 0) b64 += '='
    const payload = JSON.parse(Buffer.from(b64, 'base64').toString('utf8'))
    if (payload?.role === 'anon') return 'anon'
    if (payload?.role === 'service_role') return 'service_role'
    return 'invalid'
  } catch {
    return 'invalid'
  }
}

function parseArgs(argv) {
  const args = argv.slice(2)
  const options = {
    command: 'sync',
    profile: 'development',
    target: 'all',
    quiet: false
  }

  for (const arg of args) {
    if (arg === 'sync' || arg === 'check') {
      options.command = arg
      continue
    }
    if (arg.startsWith('--profile=')) {
      options.profile = arg.split('=')[1] || options.profile
      continue
    }
    if (arg.startsWith('--target=')) {
      options.target = arg.split('=')[1] || options.target
      continue
    }
    if (arg === '--quiet') {
      options.quiet = true
    }
  }

  if (!PROFILES.includes(/** @type {'development' | 'production'} */ (options.profile))) {
    throw new Error(`Unsupported profile: ${options.profile}`)
  }

  if (!VALID_TARGETS.includes(/** @type {(typeof VALID_TARGETS)[number]} */ (options.target))) {
    throw new Error(`Unsupported target: ${options.target}`)
  }

  return /** @type {{command:'sync'|'check', profile:'development'|'production', target:(typeof VALID_TARGETS)[number], quiet:boolean}} */ (
    options
  )
}

async function readEnvFile(filePath) {
  try {
    const raw = await fs.readFile(filePath, 'utf8')
    return parseEnv(raw)
  } catch {
    return {}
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
    result[key] = unquote(value)
  }
  return result
}

function unquote(value) {
  if (
    (value.startsWith('"') && value.endsWith('"')) ||
    (value.startsWith("'") && value.endsWith("'"))
  ) {
    const inner = value.slice(1, -1)
    return value.startsWith('"') ? inner.replace(/\\"/gu, '"') : inner
  }
  return value
}

function serializeValue(value) {
  return JSON.stringify(value ?? '')
}

function setIfMissing(record, key, value) {
  if (!record[key] && value) {
    record[key] = value
  }
}

function getProfileSourcePath(profile) {
  return SOURCE_FILE_MAP[profile]
}

/**
 * 解析 wrangler.toml 某 vars 段内的字符串键值（只取 "…" 字面量）。
 * @param {string} raw
 * @param {string} sectionHeader 如 `[vars]` 或 `[env.production.vars]`
 * @returns {Record<string, string> | null} 段不存在返回 null（fail-closed 由调用方处理）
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

/**
 * @returns {Promise<{ topVars: Record<string, string>, productionVars: Record<string, string> }>}
 */
async function loadWranglerAuthority() {
  let raw
  try {
    raw = await fs.readFile(wranglerTomlPath, 'utf8')
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error)
    throw new Error(`wrangler.toml read failed: ${reason}`)
  }
  const topVars = parseWranglerVarsSection(raw, '[vars]')
  const productionVars = parseWranglerVarsSection(raw, '[env.production.vars]')
  if (!topVars) throw new Error('wrangler.toml missing [vars] section')
  if (!productionVars) throw new Error('wrangler.toml missing [env.production.vars] section')
  return { topVars, productionVars }
}

/**
 * 从 process.env 拾取白名单键；仅非空字符串覆盖文件值（空串 / 未设忽略）。
 * 本地无相关环境变量时结果与只读文件一致。
 */
function pickProcessEnvOverrides() {
  /** @type {Record<string, string>} */
  const result = {}
  for (const key of PROCESS_ENV_SOURCE_KEYS) {
    const raw = process.env[key]
    if (typeof raw !== 'string') continue
    const value = raw.trim()
    if (!value) continue
    result[key] = value
  }
  return result
}

/**
 * 从 env 中剔除 Supabase profile 专属三键（shared / process 泄漏防护）。
 * @param {Record<string, string>} env
 */
function omitSupabaseProfileKeys(env) {
  /** @type {Record<string, string>} */
  const result = { ...env }
  for (const key of SUPABASE_PROFILE_KEYS) {
    delete result[key]
  }
  return result
}

/**
 * @param {'development' | 'production'} profile
 * @param {{ applyProcessEnv?: boolean }} [options]
 */
async function loadSourceEnv(profile, options = {}) {
  const applyProcessEnv = options.applyProcessEnv !== false
  const legacyEnv = await readEnvFile(envLegacyDevPath)
  const profilePath = getProfileSourcePath(profile)
  const profileFileEnv = await readEnvFile(profilePath)
  const profileEnv = {
    ...pickEnv(legacyEnv, LEGACY_SHARED_FALLBACK_KEYS),
    ...pickEnv(legacyEnv, LEGACY_PROFILE_KEYS[profile]),
    ...profileFileEnv
  }

  // Supabase 三键只认本 profile 源文件；legacy 回落不得覆盖 profile 文件
  for (const key of SUPABASE_PROFILE_KEYS) {
    if (profileFileEnv[key]) profileEnv[key] = profileFileEnv[key]
    else delete profileEnv[key]
  }

  /** @type {Record<string, string>} */
  let processOverrides = applyProcessEnv ? pickProcessEnvOverrides() : {}
  if (profile === 'development') {
    // development 禁止 process.env 代填 / 覆盖 Supabase 三键
    processOverrides = omitSupabaseProfileKeys(processOverrides)
  } else if (profile === 'production') {
    // Pages 无本地 profile 文件时允许 process.env 作为 production 来源；有本地文件则以文件为准
    const hasLocalProfileFile = await pathExists(profilePath)
    if (hasLocalProfileFile) {
      for (const key of SUPABASE_PROFILE_KEYS) {
        if (profileFileEnv[key]) delete processOverrides[key]
      }
    }
  }

  /** @type {Record<string, string>} */
  let merged = { ...profileEnv, ...processOverrides }

  if (profile === 'development' && isDevKeychainEnabled()) {
    const fromKeychain = loadDevKeychainSecrets()
    // wrangler 权威公开键即使钥匙串仍有残留也不读
    for (const key of WRANGLER_PUBLIC_AUTHORITY_KEYS) {
      delete fromKeychain[key]
    }
    merged = { ...merged, ...fromKeychain }
  }

  return merged
}

function pickEnv(env, keys) {
  /** @type {Record<string, string>} */
  const result = {}
  for (const key of keys) {
    if (env[key]) result[key] = env[key]
  }
  return result
}

/**
 * 纯源 env 归一化（不读 worker/.dev.vars）。
 * @param {'development' | 'production'} profile
 * @param {Record<string, string>} sourceEnv
 * @param {{ productionDodoEnvironment?: string }} [wranglerHints]
 */
function normalizeEnv(profile, sourceEnv, wranglerHints = {}) {
  const normalized = { ...sourceEnv }
  const defaults = PROFILE_DEFAULTS[profile]

  setIfMissing(normalized, 'WEBSITE_URL', defaults.WEBSITE_URL)
  setIfMissing(normalized, 'VITE_WEBSITE_URL', normalized.WEBSITE_URL || defaults.VITE_WEBSITE_URL)
  setIfMissing(
    normalized,
    'VITE_API_BASE_URL',
    sourceEnv.VITE_CLOUDFLARE_WORKER_URL || defaults.VITE_API_BASE_URL
  )
  setIfMissing(
    normalized,
    'VITE_CLOUDFLARE_WORKER_URL',
    normalized.VITE_API_BASE_URL || defaults.VITE_CLOUDFLARE_WORKER_URL
  )
  setIfMissing(
    normalized,
    'PUBLIC_API_BASE_URL',
    normalized.VITE_API_BASE_URL || defaults.PUBLIC_API_BASE_URL
  )

  // 兼容 Pages 旧机密名：PUBLIC_SUPABASE_* 可作为 SUPABASE_* 别名来源
  setIfMissing(normalized, 'SUPABASE_URL', normalized.PUBLIC_SUPABASE_URL)
  setIfMissing(normalized, 'SUPABASE_ANON_KEY', normalized.PUBLIC_SUPABASE_ANON_KEY)

  setIfMissing(normalized, 'VITE_SUPABASE_URL', normalized.SUPABASE_URL)
  setIfMissing(normalized, 'VITE_SUPABASE_ANON_KEY', normalized.SUPABASE_ANON_KEY)

  if (profile === 'development') {
    setIfMissing(normalized, 'DODO_PAYMENTS_ENVIRONMENT', defaults.DODO_PAYMENTS_ENVIRONMENT)
  } else {
    const fromWrangler = (wranglerHints.productionDodoEnvironment || '').trim()
    setIfMissing(normalized, 'DODO_PAYMENTS_ENVIRONMENT', fromWrangler || 'test_mode')
  }

  normalized.VITE_RUNTIME_ENV = defaults.VITE_RUNTIME_ENV

  for (const key of SHARED_OPTIONAL_KEYS) {
    if (!(key in normalized)) normalized[key] = ''
  }

  return normalized
}

function renderEnvFile(title, keys, env, includeEmpty = false) {
  const lines = ['# Auto-generated by scripts/dev-env.mjs', `# ${title}`]
  for (const key of keys) {
    const value = env[key]
    if (!includeEmpty && !value) continue
    lines.push(`${key}=${serializeValue(value)}`)
  }
  return `${lines.join('\n')}\n`
}

function buildExtensionEnvFile(profile, env, options = {}) {
  const omitKeychain = options.omitKeychainSecrets === true
  const omitSet = omitKeychain ? new Set(DEV_KEYCHAIN_KEYS) : new Set()
  /** @type {Record<string, string>} */
  const output = {}
  for (const key of EXTENSION_KEYS) {
    if (omitSet.has(key)) continue
    if (env[key]) output[key] = env[key]
  }
  return renderEnvFile(`Extension Runtime (${profile})`, EXTENSION_KEYS, output)
}

/**
 * @param {Record<string, string>} env 源归一化 env（WORKER_KEYS）
 * @param {Record<string, string>} optionalOverlay 仅 WORKER_OPTIONAL_KEYS
 * @param {{ omitKeychainSecrets?: boolean }} [options] darwin dev：机密经 process.env 注入 wrangler
 */
function buildWorkerEnvFile(env, optionalOverlay = {}, options = {}) {
  const omitKeychain = options.omitKeychainSecrets === true
  const omitSet = omitKeychain ? new Set(DEV_KEYCHAIN_KEYS) : new Set()
  /** @type {Record<string, string>} */
  const output = {}
  for (const key of WORKER_KEYS) {
    if (omitSet.has(key)) continue
    if (env[key]) output[key] = env[key]
  }
  for (const key of WORKER_OPTIONAL_KEYS) {
    if (optionalOverlay[key]) output[key] = optionalOverlay[key]
  }
  const orderedKeys = [...WORKER_KEYS, ...WORKER_OPTIONAL_KEYS.filter(k => output[k])]
  return renderEnvFile('Worker Runtime (development)', orderedKeys, output)
}

/**
 * 官网生成 `.env.*`：**始终**写入 WEBSITE_KEYS 的 PUBLIC_* 目标键。
 * 不跟 worker 一样 omit Keychain——Astro 客户端只认 `PUBLIC_*`；omit 后磁盘只剩
 * API_BASE、钥匙串又只注入源键 `SUPABASE_*` → 登录 OAuth/Turnstile 静默缺配置。
 * anon / sitekey 本属公开面，落盘到 gitignore 的 website/.env.* 符合约定。
 */
function buildWebsiteEnvFile(profile, env, _options = {}) {
  /** @type {Record<string,string>} */
  const websiteEnv = {}
  for (const [targetKey, sourceKey] of WEBSITE_KEYS) {
    if (env[sourceKey]) websiteEnv[targetKey] = env[sourceKey]
  }
  return renderEnvFile(
    `Website Runtime (${profile})`,
    WEBSITE_KEYS.map(([key]) => key),
    websiteEnv
  )
}

const WEBSITE_GENERATED_HEADER_LINE = '# Auto-generated by scripts/dev-env.mjs'
const WEBSITE_GENERATED_TITLE_PREFIX = '# Website Runtime ('

/**
 * 判定遗留 website/.env 是否为本工具生成头。
 * @param {string} raw
 * @returns {boolean}
 */
function isGeneratedWebsiteLegacyEnv(raw) {
  const lines = raw.split(/\r?\n/u)
  const first = (lines[0] || '').trim()
  const second = (lines[1] || '').trim()
  return (
    first === WEBSITE_GENERATED_HEADER_LINE && second.startsWith(WEBSITE_GENERATED_TITLE_PREFIX)
  )
}

/**
 * 处理遗留 website/.env。
 * - sync（默认）：本工具生成头双行匹配则删除；非生成不删。
 * - check（readonly）：命中生成头只报 ERR，不 unlink。
 * @param {{ quiet?: boolean, alwaysReport?: boolean, readonly?: boolean }} [options]
 *   quiet — sync 时静默；alwaysReport — 即使 quiet 也报告；readonly — check 只读
 * @returns {Promise<'removed' | 'legacy_generated' | 'foreign' | 'absent'>}
 */
async function handleLegacyWebsiteEnv(options = {}) {
  const quiet = options.quiet === true
  const alwaysReport = options.alwaysReport === true
  const readonly = options.readonly === true
  if (!(await pathExists(websiteLegacyEnvPath))) return 'absent'

  let raw = ''
  try {
    raw = await fs.readFile(websiteLegacyEnvPath, 'utf8')
  } catch {
    return 'absent'
  }

  if (!isGeneratedWebsiteLegacyEnv(raw)) return 'foreign'

  // check 路径：只报 ERR，保留文件（env:check 只读化）
  if (readonly) {
    console.log(
      'ERR website/.env is a legacy generated file (run env:sync to remove; use .env.development / .env.production)'
    )
    return 'legacy_generated'
  }

  await fs.unlink(websiteLegacyEnvPath)
  if (!quiet || alwaysReport) {
    console.log('removed legacy generated website/.env (use .env.development / .env.production)')
  }
  return 'removed'
}

/**
 * @param {string} filePath
 * @param {string} content
 * @param {{ mode?: number }} [options]
 */
async function writeFileIfChanged(filePath, content, options = {}) {
  let changed = false
  try {
    const current = await fs.readFile(filePath, 'utf8')
    if (current !== content) {
      await fs.mkdir(path.dirname(filePath), { recursive: true })
      await fs.writeFile(filePath, content, 'utf8')
      changed = true
    }
  } catch {
    await fs.mkdir(path.dirname(filePath), { recursive: true })
    await fs.writeFile(filePath, content, 'utf8')
    changed = true
  }

  if (typeof options.mode === 'number') {
    await fs.chmod(filePath, options.mode)
  }

  return changed
}

function isLocalHttp(url) {
  return /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?(?:\/|$)/u.test(url)
}

function isRemoteHttps(url) {
  return /^https:\/\//u.test(url) && !/localhost|127\.0\.0\.1/u.test(url)
}

/**
 * @param {Record<string, string>} env
 * @param {{ target?: string }} [options]
 */
function getMissing(env, options = {}) {
  const target = options.target || 'all'
  const requiredKeys = getRequiredKeysForTarget(target)
  const needsWorkerSecrets = target === 'worker' || target === 'all'
  return {
    required: requiredKeys.filter(key => !env[key]),
    dodo: needsWorkerSecrets ? [...PRODUCTION_SECRET_GROUPS.dodo].filter(key => !env[key]) : []
  }
}

function getChecks(profile, env) {
  if (profile === 'development') {
    return [
      ['WEBSITE_URL', env.WEBSITE_URL, isLocalHttp(env.WEBSITE_URL || '')],
      ['VITE_WEBSITE_URL', env.VITE_WEBSITE_URL, isLocalHttp(env.VITE_WEBSITE_URL || '')],
      ['VITE_API_BASE_URL', env.VITE_API_BASE_URL, isLocalHttp(env.VITE_API_BASE_URL || '')],
      ['SUPABASE_URL', env.SUPABASE_URL, isRemoteHttps(env.SUPABASE_URL || '')],
      ['VITE_SUPABASE_URL', env.VITE_SUPABASE_URL, isRemoteHttps(env.VITE_SUPABASE_URL || '')]
    ]
  }

  const publicSupabaseUrl = (env.PUBLIC_SUPABASE_URL || env.SUPABASE_URL || '').trim()
  const publicSupabaseAnonKey = (env.PUBLIC_SUPABASE_ANON_KEY || env.SUPABASE_ANON_KEY || '').trim()
  const turnstileSiteKey = (env.PUBLIC_TURNSTILE_SITE_KEY || '').trim()
  return [
    ['WEBSITE_URL', env.WEBSITE_URL, isRemoteHttps(env.WEBSITE_URL || '')],
    ['VITE_WEBSITE_URL', env.VITE_WEBSITE_URL, isRemoteHttps(env.VITE_WEBSITE_URL || '')],
    ['VITE_API_BASE_URL', env.VITE_API_BASE_URL, isRemoteHttps(env.VITE_API_BASE_URL || '')],
    ['SUPABASE_URL', env.SUPABASE_URL, isRemoteHttps(env.SUPABASE_URL || '')],
    ['VITE_SUPABASE_URL', env.VITE_SUPABASE_URL, isRemoteHttps(env.VITE_SUPABASE_URL || '')],
    [
      'PUBLIC_SUPABASE_URL',
      publicSupabaseUrl ? '(set)' : '(missing)',
      publicSupabaseUrl.length > 0 && isRemoteHttps(publicSupabaseUrl)
    ],
    [
      'PUBLIC_SUPABASE_ANON_KEY',
      publicSupabaseAnonKey ? '(set)' : '(missing)',
      publicSupabaseAnonKey.length > 0
    ],
    [
      'PUBLIC_TURNSTILE_SITE_KEY',
      turnstileSiteKey ? '(set)' : '(missing)',
      turnstileSiteKey.length > 0
    ]
  ]
}

function hasUnsafeProductionValues(env) {
  const candidates = [
    env.WEBSITE_URL,
    env.VITE_WEBSITE_URL,
    env.VITE_API_BASE_URL,
    env.VITE_CLOUDFLARE_WORKER_URL
  ].filter(Boolean)
  return candidates.some(value => /localhost|127\.0\.0\.1/u.test(value))
}

/**
 * 校验覆盖层：仅允许 WORKER_OPTIONAL_KEYS；WORKER_KEYS / 未知键 → ERR（只列键名）。
 * @param {Record<string, string>} overlay
 * @returns {{ ok: boolean, badKeys: string[] }}
 */
function validateWorkerOptionalOverlay(overlay) {
  const badKeys = Object.keys(overlay).filter(
    key => WORKER_KEY_SET.has(key) || !WORKER_OPTIONAL_KEY_SET.has(key)
  )
  return { ok: badKeys.length === 0, badKeys: badKeys.sort() }
}

/**
 * 公开键角色门 / Turnstile / Dodo / Supabase wrangler 权威。
 * 只输出键名与结论，绝不打印值。
 * @param {Record<string, string>} env
 * @param {{ target: string, profile: string, wranglerAuthorityVars?: Record<string, string> | null, wranglerError?: string | null }} options
 * @returns {boolean}
 */
function printSecurityGates(env, options) {
  let ok = true
  const target = options.target
  const needsWorkerSecrets = target === 'worker' || target === 'all'

  if (env.SUPABASE_ANON_KEY) {
    if (isPublishableAnonKey(env.SUPABASE_ANON_KEY)) {
      console.log('OK  SUPABASE_ANON_KEY role=publishable')
    } else {
      console.log('ERR SUPABASE_ANON_KEY must start with sb_publishable_')
      ok = false
    }
  }

  if (env.VITE_SUPABASE_ANON_KEY) {
    if (isPublishableAnonKey(env.VITE_SUPABASE_ANON_KEY)) {
      console.log('OK  VITE_SUPABASE_ANON_KEY role=publishable')
    } else {
      console.log('ERR VITE_SUPABASE_ANON_KEY must start with sb_publishable_')
      ok = false
    }
  }

  if (needsWorkerSecrets && env.SUPABASE_SERVICE_ROLE_KEY) {
    const serviceRole = classifySupabaseKeyRole(env.SUPABASE_SERVICE_ROLE_KEY)
    if (serviceRole !== 'service_role') {
      console.log(`ERR SUPABASE_SERVICE_ROLE_KEY invalid role=${serviceRole}`)
      ok = false
    } else if (env.SUPABASE_ANON_KEY && env.SUPABASE_SERVICE_ROLE_KEY === env.SUPABASE_ANON_KEY) {
      console.log('ERR SUPABASE_SERVICE_ROLE_KEY must not equal SUPABASE_ANON_KEY')
      ok = false
    } else {
      console.log('OK  SUPABASE_SERVICE_ROLE_KEY role=service_role')
    }
  }

  for (const err of collectPublishableFormatErrors(env)) {
    // anon 前缀已在上方单独打日志；此处只补 sitekey 引号 / sitekey=secret
    if (err.includes('must start with sb_publishable_')) continue
    console.log(`ERR ${err}`)
    ok = false
  }

  // 公开权威门：development→顶层 [vars]；production→[env.production.vars]（只报键名）
  if (options.wranglerError) {
    console.log(`ERR wrangler authority: ${options.wranglerError}`)
    ok = false
  } else if (options.wranglerAuthorityVars) {
    const authorityLabel =
      options.profile === 'production' ? 'wrangler [env.production.vars]' : 'wrangler [vars]'
    for (const key of ['SUPABASE_URL', 'SUPABASE_ANON_KEY', 'TURNSTILE_SITE_KEY']) {
      const expected = (options.wranglerAuthorityVars[key] || '').trim()
      if (!expected) {
        console.log(`ERR ${key} missing in ${authorityLabel}`)
        ok = false
        continue
      }
      if (key === 'SUPABASE_ANON_KEY' && !isPublishableAnonKey(expected)) {
        console.log(`ERR ${key} in ${authorityLabel} must start with sb_publishable_`)
        ok = false
      }
      if (key === 'TURNSTILE_SITE_KEY') {
        const actualSite = (env.TURNSTILE_SITE_KEY || env.PUBLIC_TURNSTILE_SITE_KEY || '').trim()
        if (actualSite && actualSite !== expected) {
          console.log(`ERR PUBLIC_TURNSTILE_SITE_KEY does not match ${authorityLabel}`)
          ok = false
        }
        continue
      }
      const actual = (env[key] || '').trim()
      if (actual && actual !== expected) {
        console.log(`ERR ${key} does not match ${authorityLabel}`)
        ok = false
      }
    }
  }

  // Dodo 门（target=worker|all）
  if (needsWorkerSecrets) {
    const dodoEnv = (env.DODO_PAYMENTS_ENVIRONMENT || '').trim()
    if (dodoEnv && dodoEnv !== 'test_mode' && dodoEnv !== 'live_mode') {
      console.log('ERR DODO_PAYMENTS_ENVIRONMENT must be test_mode or live_mode')
      ok = false
    }

    const apiKey = (env.DODO_PAYMENTS_API_KEY || '').trim()
    if (apiKey) {
      const expectedPrefix = dodoEnv === 'live_mode' ? 'dodo_live_' : 'dodo_test_'
      if (apiKey.startsWith('dodo_live_') || apiKey.startsWith('dodo_test_')) {
        if (!apiKey.startsWith(expectedPrefix)) {
          console.log(
            `ERR DODO_PAYMENTS_API_KEY prefix does not match DODO_PAYMENTS_ENVIRONMENT (expected ${expectedPrefix})`
          )
          ok = false
        }
      } else if (dodoEnv === 'live_mode') {
        // 无标签：live_mode 必须挡门（expected dodo_live_）；test_mode 仍 WARN
        console.log(
          `ERR DODO_PAYMENTS_API_KEY unexpected prefix family (expected ${expectedPrefix})`
        )
        ok = false
      } else {
        // 非 dodo_test_/dodo_live_ 族：test_mode 不挡门，但提示（本地遗留格式）
        console.log(
          `WARN DODO_PAYMENTS_API_KEY unexpected prefix family (expected ${expectedPrefix})`
        )
      }
    }

    const webhookKey = (env.DODO_PAYMENTS_WEBHOOK_KEY || '').trim()
    if (webhookKey && !webhookKey.startsWith('whsec_')) {
      console.log('ERR DODO_PAYMENTS_WEBHOOK_KEY must start with whsec_')
      ok = false
    }

    const dodoGroup = [...PRODUCTION_SECRET_GROUPS.dodo]
    const dodoMissing = dodoGroup.filter(key => !(env[key] || '').trim())
    if (dodoEnv === 'live_mode' && dodoMissing.length) {
      console.log(`ERR live_mode dodo missing: ${dodoMissing.join(', ')}`)
      ok = false
    }

    const founding = [...PRODUCTION_SECRET_GROUPS.dodoFounding]
    const foundingPresent = founding.filter(key => (env[key] || '').trim())
    const foundingMissing = founding.filter(key => !(env[key] || '').trim())
    if (foundingPresent.length > 0 && foundingMissing.length > 0) {
      console.log(
        `ERR founding product ids partial: present=${foundingPresent.join(', ')}; missing=${foundingMissing.join(', ')}`
      )
      ok = false
    }
    if ((env.BILLING_FOUNDING_ENABLED || '').trim() === 'true' && foundingMissing.length) {
      console.log(`ERR BILLING_FOUNDING_ENABLED=true requires: ${founding.join(', ')}`)
      ok = false
    }
  }

  return ok
}

function printProcessEnvOverrides(overrideKeys) {
  if (!overrideKeys.length) return
  console.log(`process.env overrides: ${overrideKeys.join(', ')}`)
}

function printCheck(profile, env, options = {}) {
  const target = options.target || 'all'
  const missing = getMissing(env, { target })
  const targetLabel = target === 'all' ? '' : `, target=${target}`
  console.log(`Env Check (${profile}${targetLabel})`)

  for (const [key, value, ok] of getChecks(profile, env)) {
    console.log(`${ok ? 'OK ' : 'ERR'} ${key}=${value || '(missing)'}`)
  }

  const securityOk = printSecurityGates(env, {
    target,
    profile,
    wranglerAuthorityVars: options.wranglerAuthorityVars,
    wranglerError: options.wranglerError
  })

  if (profile === 'production' && hasUnsafeProductionValues(env)) {
    console.log('ERR production profile contains localhost / 127.0.0.1')
  }

  if (missing.required.length) console.log(`ERR required missing: ${missing.required.join(', ')}`)
  else if (target === 'website' || target === 'extension')
    console.log(`OK required ${target} keys complete`)
  else console.log('OK required worker secrets complete')

  // dodo 仅 worker|all；extension/website 不连带 WARN
  if (target === 'worker' || target === 'all') {
    if (missing.dodo.length) console.log(`WARN dodo missing: ${missing.dodo.join(', ')}`)
    else console.log('OK dodo credentials complete')
  }

  return (
    securityOk &&
    missing.required.length === 0 &&
    !getChecks(profile, env).some(([, , ok]) => !ok) &&
    !(profile === 'production' && hasUnsafeProductionValues(env))
  )
}

/**
 * check 只读：用「仅文件源」渲染期望内容，与磁盘比对。
 * @returns {Promise<boolean>}
 */
async function verifyGeneratedFiles(options, fileOnlyNormalized, optionalOverlay) {
  const hasKeychainDev =
    options.profile === 'development' &&
    isDevKeychainEnabled() &&
    Object.keys(loadDevKeychainSecrets()).length > 0
  const hasLocalSources =
    hasKeychainDev ||
    (await pathExists(getProfileSourcePath(options.profile))) ||
    (await pathExists(envLegacyDevPath))

  if (!hasLocalSources) {
    console.log('OK generated file check skipped (no local env source files)')
    return true
  }

  /** @type {Array<{ rel: string, path: string, expected: string }>} */
  const comparisons = []
  const targets = new Set(
    options.target === 'all'
      ? ['extension', 'website', ...(options.profile === 'development' ? ['worker'] : [])]
      : [options.target]
  )

  if (targets.has('extension')) {
    const extensionEnvPath = path.join(extensionRuntimeDir, `.env.${options.profile}`)
    comparisons.push({
      rel: path.relative(repoRoot, extensionEnvPath),
      path: extensionEnvPath,
      expected: buildExtensionEnvFile(options.profile, fileOnlyNormalized, {
        omitKeychainSecrets: shouldOmitKeychainSecretsFromDevVars(options.profile)
      })
    })
  }

  if (targets.has('worker') && options.profile === 'development') {
    const omitKc = shouldOmitKeychainSecretsFromDevVars(options.profile)
    let expected = buildWorkerEnvFile(fileOnlyNormalized, optionalOverlay, {
      omitKeychainSecrets: omitKc
    })
    // sync 后 disk = omit 产物 + materialize 追加；期望须同构，否则永远 stale
    if (omitKc && isDevKeychainEnabled()) {
      const keychainEnv = loadDevKeychainSecrets()
      for (const key of WRANGLER_PUBLIC_AUTHORITY_KEYS) {
        delete keychainEnv[key]
      }
      /** @type {Set<string>} */
      const present = new Set()
      for (const line of expected.split(/\r?\n/u)) {
        const trimmed = line.trim()
        if (!trimmed || trimmed.startsWith('#')) continue
        const idx = trimmed.indexOf('=')
        if (idx > 0) present.add(trimmed.slice(0, idx))
      }
      /** @type {string[]} */
      const additions = []
      for (const key of WORKER_KEYS) {
        if (present.has(key)) continue
        const value =
          keychainEnv[key]?.trim() ||
          fileOnlyNormalized[key]?.trim() ||
          optionalOverlay[key]?.trim()
        if (!value) continue
        additions.push(`${key}=${serializeValue(value)}`)
      }
      if (additions.length) {
        expected = `${expected.trimEnd()}\n${additions.join('\n')}\n`
      }
    }
    comparisons.push({
      rel: 'worker/.dev.vars',
      path: workerEnvPath,
      expected
    })
  }

  if (targets.has('website')) {
    const websiteEnvPath = getWebsiteEnvPath(options.profile)
    comparisons.push({
      rel: path.relative(repoRoot, websiteEnvPath),
      path: websiteEnvPath,
      expected: buildWebsiteEnvFile(options.profile, fileOnlyNormalized, {
        omitKeychainSecrets: shouldOmitKeychainSecretsFromDevVars(options.profile)
      })
    })
  }

  let ok = true

  // 遗留 website/.env：check 只读——生成头 → ERR（不删）；非生成 → ERR
  if (targets.has('website')) {
    const legacy = await handleLegacyWebsiteEnv({
      quiet: options.quiet,
      alwaysReport: true,
      readonly: true
    })
    if (legacy === 'foreign') {
      console.log(
        'ERR website/.env is not generated by dev-env; move its keys to source env files and remove it'
      )
      ok = false
    } else if (legacy === 'legacy_generated') {
      ok = false
    }
  }

  for (const item of comparisons) {
    try {
      const current = await fs.readFile(item.path, 'utf8')
      if (current !== item.expected) {
        console.log(`ERR generated file stale: ${item.rel} (run env:sync first)`)
        ok = false
      }
    } catch {
      console.log(`ERR generated file stale: ${item.rel} (missing; run env:sync first)`)
      ok = false
    }
  }

  if (ok && comparisons.length) {
    console.log(`OK generated files match (${comparisons.map(item => item.rel).join(', ')})`)
  } else if (ok) {
    console.log('OK generated file check skipped (no applicable files for target/profile)')
  }

  return ok
}

async function sync(options) {
  /** @type {Record<string, string> | null} */
  let wranglerAuthorityVars = null
  let wranglerHints = {}
  try {
    const authority = await loadWranglerAuthority()
    wranglerAuthorityVars =
      options.profile === 'production' ? authority.productionVars : authority.topVars
    wranglerHints = {
      productionDodoEnvironment: authority.productionVars.DODO_PAYMENTS_ENVIRONMENT || ''
    }
  } catch {
    // sync 时 wrangler 失败不阻断写入；check 会 fail-closed
  }

  const sourceEnv = await loadSourceEnv(options.profile)
  const normalizedEnv = applyWranglerPublicAuthority(
    normalizeEnv(options.profile, sourceEnv, wranglerHints),
    wranglerAuthorityVars
  )
  const optionalOverlay =
    options.profile === 'development' && (await pathExists(workerEnvLocalPath))
      ? await readEnvFile(workerEnvLocalPath)
      : {}

  const targets = new Set(
    options.target === 'all'
      ? ['extension', 'website', ...(options.profile === 'development' ? ['worker'] : [])]
      : [options.target]
  )

  const changed = []

  if (targets.has('extension')) {
    const extensionEnvPath = path.join(extensionRuntimeDir, `.env.${options.profile}`)
    const updated = await writeFileIfChanged(
      extensionEnvPath,
      buildExtensionEnvFile(options.profile, normalizedEnv, {
        omitKeychainSecrets: shouldOmitKeychainSecretsFromDevVars(options.profile)
      })
    )
    if (updated) changed.push(path.relative(repoRoot, extensionEnvPath))
  }

  if (targets.has('worker') && options.profile === 'development') {
    const omitKc = shouldOmitKeychainSecretsFromDevVars(options.profile)
    // 永不写入 .dev.vars.local；macOS dev 机密走 Keychain + process.env，不落盘 .dev.vars
    const updated = await writeFileIfChanged(
      workerEnvPath,
      buildWorkerEnvFile(normalizedEnv, optionalOverlay, { omitKeychainSecrets: omitKc }),
      { mode: 0o600 }
    )
    if (updated) changed.push('worker/.dev.vars')
    // wrangler dev 只读 .dev.vars；extension watch 等也会 sync worker，须每次把钥匙串 WORKER 闭集合并回盘
    if (omitKc && isDevKeychainEnabled()) {
      const keychainEnv = loadDevKeychainSecrets()
      /** @type {Record<string, string>} */
      const forWrangler = { ...normalizedEnv, ...optionalOverlay }
      for (const key of WORKER_KEYS) {
        const value = keychainEnv[key]?.trim() || normalizedEnv[key]?.trim()
        if (value) forWrangler[key] = value
      }
      const materialized = materializeWorkerWranglerDevVars(forWrangler)
      if (materialized.wrote) {
        if (!changed.includes('worker/.dev.vars')) changed.push('worker/.dev.vars')
        if (!options.quiet) {
          console.log(
            `OK worker/.dev.vars 已合并钥匙串 WORKER 闭集：${materialized.addedKeys.join(', ')}`
          )
        }
      }
    }
  }

  if (targets.has('website')) {
    await handleLegacyWebsiteEnv({ quiet: options.quiet })
    const websiteEnvPath = getWebsiteEnvPath(options.profile)
    const updated = await writeFileIfChanged(
      websiteEnvPath,
      buildWebsiteEnvFile(options.profile, normalizedEnv, {
        omitKeychainSecrets: shouldOmitKeychainSecretsFromDevVars(options.profile)
      })
    )
    if (updated) changed.push(path.relative(repoRoot, websiteEnvPath))
  }

  if (!options.quiet) {
    if (changed.length) console.log(`synced env files: ${changed.join(', ')}`)
    else console.log('env files already up to date')
    printProcessEnvOverrides(Object.keys(pickProcessEnvOverrides()).sort())
  }

  return normalizedEnv
}

async function runCheck(options) {
  const overrideKeys = Object.keys(pickProcessEnvOverrides()).sort()
  printProcessEnvOverrides(overrideKeys)

  /** @type {Record<string, string> | null} */
  let wranglerAuthorityVars = null
  /** @type {string | null} */
  let wranglerError = null
  /** @type {string} */
  let productionDodoEnvironment = ''
  try {
    const authority = await loadWranglerAuthority()
    wranglerAuthorityVars =
      options.profile === 'production' ? authority.productionVars : authority.topVars
    productionDodoEnvironment = authority.productionVars.DODO_PAYMENTS_ENVIRONMENT || ''
  } catch (error) {
    wranglerError = error instanceof Error ? error.message : String(error)
  }

  const sourceEnv = await loadSourceEnv(options.profile)
  const fileOnlySourceEnv = await loadSourceEnv(options.profile, { applyProcessEnv: false })
  const wranglerHints = { productionDodoEnvironment }
  const normalizedEnv = applyWranglerPublicAuthority(
    normalizeEnv(options.profile, sourceEnv, wranglerHints),
    wranglerAuthorityVars
  )
  const fileOnlyNormalized = applyWranglerPublicAuthority(
    normalizeEnv(options.profile, fileOnlySourceEnv, wranglerHints),
    wranglerAuthorityVars
  )

  const optionalOverlay =
    options.profile === 'development' && (await pathExists(workerEnvLocalPath))
      ? await readEnvFile(workerEnvLocalPath)
      : {}

  let overlayOk = true
  if (Object.keys(optionalOverlay).length) {
    const validation = validateWorkerOptionalOverlay(optionalOverlay)
    if (!validation.ok) {
      console.log(
        `ERR worker/.dev.vars.local invalid keys (WORKER_KEYS belong in source files): ${validation.badKeys.join(', ')}`
      )
      overlayOk = false
    }
  }

  // 退役 shared 层：文件存在即失败（防 env:sync 与「写哪一层」再漂移）
  let sharedLayerOk = true
  if (await pathExists(envSharedPath)) {
    console.log(
      'ERR .env.shared.local is retired; run bun run env:migrate:single-layer then bun run env:sync:dev'
    )
    sharedLayerOk = false
  }

  let devPlaintextOk = true
  if (options.profile === 'development' && isDevKeychainEnabled()) {
    if (await pathExists(envDevelopmentPath)) {
      console.log(
        'ERR .env.development.local retired (macOS dev → yiveno Keychain); run bun run env:keychain:migrate -- --purge-local'
      )
      devPlaintextOk = false
    }
    if (await pathExists(envSharedMigratedPath)) {
      console.log('ERR remove .env.shared.local.migrated after Keychain migrate')
      devPlaintextOk = false
    }
  }

  const staleOk = await verifyGeneratedFiles(options, fileOnlyNormalized, optionalOverlay)
  const checkOk = printCheck(options.profile, normalizedEnv, {
    target: options.target,
    wranglerAuthorityVars,
    wranglerError
  })
  return overlayOk && sharedLayerOk && devPlaintextOk && staleOk && checkOk
}

async function main() {
  const options = parseArgs(process.argv)

  if (options.command === 'check') {
    const ok = await runCheck(options)
    process.exit(ok ? 0 : 1)
  }

  await sync(options)
}

await main()
