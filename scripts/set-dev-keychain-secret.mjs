#!/usr/bin/env bun
/**
 * 补录单个 development 键到 macOS Keychain（值从 stdin 读入，不回显 secret）。
 */

import {
  isDevKeychainEnabled,
  isDevKeychainSecretKey,
  writeDevKeychainSecret
} from './dev-secrets-keychain.mjs'
import { readKeychainSetValue } from './keychain-set-read-stdin.mjs'

const key = process.argv[2]?.trim()
if (!key) {
  console.log('用法: bun run env:keychain:set -- <KEY>   # 交互粘贴或管道 stdin')
  process.exit(1)
}

if (!isDevKeychainEnabled()) {
  console.log('ERR dev Keychain 仅 macOS')
  process.exit(1)
}

if (!isDevKeychainSecretKey(key)) {
  console.log(`ERR 非 dev Keychain 闭集键: ${key}`)
  console.log('列闭集: bun run env:keychain:list')
  process.exit(1)
}

const value = await readKeychainSetValue()
if (!value.trim()) {
  console.log(`ERR 输入为空，未写入 ${key}`)
  process.exit(1)
}

const ok = writeDevKeychainSecret(key, value)
if (!ok) {
  console.log(`ERR Keychain 写入或校验失败: ${key}`)
  process.exit(1)
}

console.log(`OK Keychain 已保存: ${key}`)
