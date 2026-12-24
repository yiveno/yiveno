/**
 * development · macOS：专属钥匙串 → process.env（全闭集键名，永不打印值）。
 */

import { applyDevKeychainToProcessEnv, isDevKeychainEnabled } from './dev-secrets-keychain.mjs'
import { ensureYivenoKeychainReady } from './yiveno-keychain-bootstrap.mjs'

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
  return { ok: true }
}
