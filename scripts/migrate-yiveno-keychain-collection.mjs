#!/usr/bin/env bun
/**
 * 将登录钥匙串中的 yiveno-dev.* 条目迁入专属 yiveno.keychain-db，对账键名后删除登录副本。
 * 永不打印 secret 值。
 */

import { createHash } from 'node:crypto'
import { spawnSync } from 'node:child_process'

import { DEV_KEYCHAIN_SECRET_KEYS } from './env-manifest.mjs'
import {
  devKeychainAccount,
  devKeychainServiceName,
  isDevKeychainEnabled,
  writeDevKeychainSecret
} from './dev-secrets-keychain.mjs'
import { ensureYivenoKeychainReady } from './yiveno-keychain-bootstrap.mjs'
import { loginKeychainPath, yivenoKeychainPath } from './yiveno-keychain-path.mjs'

function digest(value) {
  return createHash('sha256').update(value, 'utf8').digest('hex')
}

/**
 * @param {string} keychainPath
 * @param {string} service
 * @param {string} account
 */
function readFromKeychain(keychainPath, service, account) {
  const result = spawnSync(
    'security',
    ['find-generic-password', '-k', keychainPath, '-s', service, '-a', account, '-w'],
    { encoding: 'utf8' }
  )
  if (result.status !== 0) return null
  const value = (result.stdout ?? '').replace(/\n$/u, '')
  return value.length ? value : null
}

/**
 * @param {string} keychainPath
 * @param {string} service
 * @param {string} account
 */
function deleteFromKeychain(keychainPath, service, account) {
  spawnSync(
    'security',
    ['delete-generic-password', '-k', keychainPath, '-s', service, '-a', account],
    { stdio: 'ignore' }
  )
}

async function main() {
  if (!isDevKeychainEnabled()) {
    console.log('ERR 仅 macOS 支持 Yiveno 专属钥匙串')
    process.exit(1)
  }

  const ready = ensureYivenoKeychainReady()
  if (!ready.ok) {
    console.log(`ERR ${ready.reason}`)
    process.exit(1)
  }

  const loginKc = loginKeychainPath()
  const yivenoKc = yivenoKeychainPath()
  const account = devKeychainAccount()

  const movedFromLogin = []
  const alreadyInYiveno = []
  const removedFromLogin = []
  const failed = []

  for (const key of DEV_KEYCHAIN_SECRET_KEYS) {
    const service = devKeychainServiceName(key)
    const inYiveno = readFromKeychain(yivenoKc, service, account)
    const inLogin = readFromKeychain(loginKc, service, account)

    if (inYiveno && !inLogin) {
      alreadyInYiveno.push(key)
      continue
    }

    if (!inLogin && !inYiveno) {
      continue
    }

    const source = inLogin ?? inYiveno
    if (!source) continue

    if (inLogin) {
      const ok = writeDevKeychainSecret(key, inLogin)
      if (!ok) {
        failed.push(key)
        continue
      }
      const verify = readFromKeychain(yivenoKc, service, account)
      if (!verify || digest(verify) !== digest(inLogin)) {
        failed.push(key)
        continue
      }
      movedFromLogin.push(key)
      deleteFromKeychain(loginKc, service, account)
      if (!readFromKeychain(loginKc, service, account)) {
        removedFromLogin.push(key)
      }
    } else if (inYiveno) {
      alreadyInYiveno.push(key)
    }
  }

  if (failed.length) {
    console.log(`ERR 迁入失败（键名）: ${failed.sort().join(', ')}`)
    process.exit(1)
  }

  console.log(`OK 专属钥匙串: ${yivenoKc}`)
  if (movedFromLogin.length) {
    console.log(`OK 自登录钥匙串迁入（键名）: ${movedFromLogin.sort().join(', ')}`)
  }
  if (alreadyInYiveno.length) {
    console.log(`OK 已在专属钥匙串（键名）: ${alreadyInYiveno.sort().join(', ')}`)
  }
  if (removedFromLogin.length) {
    console.log(`OK 已删登录副本（键名）: ${removedFromLogin.sort().join(', ')}`)
  }
  if (!movedFromLogin.length && !alreadyInYiveno.length) {
    console.log(
      'OK 登录/专属均无 yiveno-dev 闭集条目（可先 env:keychain:migrate 或 env:keychain:set）'
    )
  }
}

await main()
