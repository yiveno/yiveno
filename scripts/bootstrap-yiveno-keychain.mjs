#!/usr/bin/env bun
/**
 * 初始化 Yiveno 专属钥匙串（yiveno.keychain-db）。
 */

import { isDevKeychainEnabled } from './dev-secrets-keychain.mjs'
import { ensureYivenoKeychainReady } from './yiveno-keychain-bootstrap.mjs'
import { yivenoKeychainPath } from './yiveno-keychain-path.mjs'

if (!isDevKeychainEnabled()) {
  console.log('SKIP 非 macOS 或 YIVENO_DEV_KEYCHAIN=0')
  process.exit(0)
}

const ready = ensureYivenoKeychainReady()
if (!ready.ok) {
  console.log(`ERR ${ready.reason}`)
  process.exit(1)
}

console.log(`OK 专属钥匙串就绪: ${yivenoKeychainPath()}`)
console.log('提示: 在「钥匙串访问」左侧应可见 yiveno；条目 service 前缀 yiveno-dev.')
