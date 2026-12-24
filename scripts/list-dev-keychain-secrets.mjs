#!/usr/bin/env bun
/**
 * 列出 dev Keychain 闭集键的存在性（仅键名，不读值到 stdout）。
 */

import { DEV_KEYCHAIN_SECRET_KEYS } from './env-manifest.mjs'
import { isDevKeychainEnabled, listDevKeychainPresence } from './dev-secrets-keychain.mjs'

if (!isDevKeychainEnabled()) {
  console.log('SKIP dev Keychain 未启用（非 macOS 或 YIVENO_DEV_KEYCHAIN=0）')
  console.log(`闭集键数: ${DEV_KEYCHAIN_SECRET_KEYS.length}`)
  process.exit(0)
}

const { present, absent } = listDevKeychainPresence()
console.log(`present (${present.length}): ${present.length ? present.join(', ') : '(none)'}`)
console.log(`absent (${absent.length}): ${absent.length ? absent.join(', ') : '(none)'}`)
