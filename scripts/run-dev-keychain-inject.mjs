/**
 * development · macOS：专属钥匙串 → process.env（全闭集键名，永不打印值）。
 *
 * 官网 Astro 只读 `PUBLIC_*`（`import.meta.env`）；钥匙串存的是源键
 * `SUPABASE_URL` / `SUPABASE_ANON_KEY` / `WEBSITE_URL`。omit 落盘后若只注入源键、
 * 不写 PUBLIC 别名 → 登录页 `PUBLIC_SUPABASE_ANON_KEY 未配置`，OAuth 笼统失败。
 */

import { WEBSITE_KEYS } from './env-manifest.mjs'
import { applyDevKeychainToProcessEnv, isDevKeychainEnabled } from './dev-secrets-keychain.mjs'
import { ensureYivenoKeychainReady } from './yiveno-keychain-bootstrap.mjs'

/** 把 WEBSITE_KEYS 源键别名写到 PUBLIC_*，供 Astro/Vite 客户端可见。 */
export function applyWebsitePublicAliasesFromProcessEnv() {
  for (const [targetKey, sourceKey] of WEBSITE_KEYS) {
    if (targetKey === sourceKey) continue
    const fromSource = (process.env[sourceKey] || '').trim()
    if (!fromSource) continue
    const existing = (process.env[targetKey] || '').trim()
    if (!existing) {
      process.env[targetKey] = fromSource
    }
  }
}

/**
 * @returns {{ ok: true } | { ok: false, reason: string }}
 */
export function prepareDevKeychainEnv() {
  if (!isDevKeychainEnabled()) {
    return { ok: true }
  }
  const ready = ensureYivenoKeychainReady()
  if (!ready.ok) {
    return ready
  }
  applyDevKeychainToProcessEnv()
  applyWebsitePublicAliasesFromProcessEnv()
  return { ok: true }
}
