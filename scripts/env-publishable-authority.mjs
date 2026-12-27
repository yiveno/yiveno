/**
 * 公开 publishable / Turnstile sitekey：唯一权威 = worker/wrangler.toml vars。
 * 纯函数；dev-env check / contract tests 共用。永不打印值。
 */

/** @type {readonly string[]} */
export const WRANGLER_PUBLIC_AUTHORITY_KEYS = Object.freeze([
  'SUPABASE_ANON_KEY',
  'VITE_SUPABASE_ANON_KEY',
  'PUBLIC_SUPABASE_ANON_KEY',
  'TURNSTILE_SITE_KEY',
  'PUBLIC_TURNSTILE_SITE_KEY'
])

export const PUBLISHABLE_PREFIX = 'sb_publishable_'

/**
 * 值首尾仍带引号（轮换时二次引号事故）。
 * @param {string | undefined} value
 */
export function hasWrappedQuotes(value) {
  const raw = typeof value === 'string' ? value.trim() : ''
  if (raw.length < 2) return false
  return (raw.startsWith('"') && raw.endsWith('"')) || (raw.startsWith("'") && raw.endsWith("'"))
}

/**
 * @param {string | undefined} value
 */
export function isPublishableAnonKey(value) {
  const raw = typeof value === 'string' ? value.trim() : ''
  return raw.startsWith(PUBLISHABLE_PREFIX)
}

/**
 * 用 wrangler profile vars 覆盖公开派生键（源文件 / 钥匙串 / process.env 一律让位）。
 * URL 亦以 wrangler 为准写入派生面（钥匙串仍可存 URL 作运维备份，sync/check 以 toml 为准）。
 * @param {Record<string, string>} env
 * @param {Record<string, string> | null | undefined} wranglerVars
 * @returns {Record<string, string>}
 */
export function applyWranglerPublicAuthority(env, wranglerVars) {
  if (!wranglerVars) return { ...env }
  /** @type {Record<string, string>} */
  const next = { ...env }

  const url = (wranglerVars.SUPABASE_URL || '').trim()
  if (url) {
    next.SUPABASE_URL = url
    next.VITE_SUPABASE_URL = url
    next.PUBLIC_SUPABASE_URL = url
  }

  const anon = (wranglerVars.SUPABASE_ANON_KEY || '').trim()
  if (anon) {
    next.SUPABASE_ANON_KEY = anon
    next.VITE_SUPABASE_ANON_KEY = anon
    next.PUBLIC_SUPABASE_ANON_KEY = anon
  }

  const siteKey = (wranglerVars.TURNSTILE_SITE_KEY || '').trim()
  if (siteKey) {
    next.TURNSTILE_SITE_KEY = siteKey
    next.PUBLIC_TURNSTILE_SITE_KEY = siteKey
  }

  return next
}

/**
 * 按构建 target 返回必需键（无关真密钥不要求）。
 * @param {string} target
 * @returns {readonly string[]}
 */
export function getRequiredKeysForTarget(target) {
  if (target === 'extension') {
    return Object.freeze(['SUPABASE_URL', 'SUPABASE_ANON_KEY'])
  }
  if (target === 'website') {
    return Object.freeze(['SUPABASE_URL', 'SUPABASE_ANON_KEY', 'PUBLIC_TURNSTILE_SITE_KEY'])
  }
  return Object.freeze(['SUPABASE_URL', 'SUPABASE_ANON_KEY', 'SUPABASE_SERVICE_ROLE_KEY'])
}

/**
 * 公开值格式门：只返回 ERR 文案（无值）。
 * @param {Record<string, string>} env
 * @returns {string[]}
 */
export function collectPublishableFormatErrors(env) {
  /** @type {string[]} */
  const errors = []

  for (const key of ['SUPABASE_ANON_KEY', 'VITE_SUPABASE_ANON_KEY', 'PUBLIC_SUPABASE_ANON_KEY']) {
    const raw = (env[key] || '').trim()
    if (!raw) continue
    if (!isPublishableAnonKey(raw)) {
      errors.push(`${key} must start with ${PUBLISHABLE_PREFIX}`)
    }
  }

  for (const key of ['PUBLIC_TURNSTILE_SITE_KEY', 'TURNSTILE_SITE_KEY']) {
    const raw = (env[key] || '').trim()
    if (!raw) continue
    if (hasWrappedQuotes(raw)) {
      errors.push(`${key} must not be wrapped in quotes`)
    }
  }

  const siteKey = (env.PUBLIC_TURNSTILE_SITE_KEY || env.TURNSTILE_SITE_KEY || '').trim()
  const turnstileSecret = (env.TURNSTILE_SECRET_KEY || '').trim()
  if (siteKey && turnstileSecret && siteKey === turnstileSecret) {
    errors.push('PUBLIC_TURNSTILE_SITE_KEY must not equal TURNSTILE_SECRET_KEY')
  }

  return errors
}
