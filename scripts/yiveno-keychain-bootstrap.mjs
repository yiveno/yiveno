/**
 * 创建 / 解锁 Yiveno 专属钥匙串并加入用户搜索列表（Keychain Access 可见）。
 * 密码策略：创建时使用空密码（-p ""），随 macOS 用户会话使用；不另设独立口令（省维护、脚本可解锁）。
 * 机密仍仅存在本机 Keychain 文件；production 不走路径。
 */

import { realpathSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import path from 'node:path'

import { yivenoKeychainExists, yivenoKeychainPath } from './yiveno-keychain-path.mjs'

/** @param {string} raw */
function normalizeKeychainPath(raw) {
  const stripped = raw.trim().replace(/^"|"$/gu, '')
  if (!stripped) return ''
  try {
    return realpathSync(stripped)
  } catch {
    return path.resolve(stripped)
  }
}

/**
 * @returns {{ ok: true, paths: string[] } | { ok: false, reason: string }}
 */
export function readUserKeychainSearchList() {
  const list = spawnSync('security', ['list-keychains', '-d', 'user'], { encoding: 'utf8' })
  if (list.status !== 0) {
    const hint = (list.stderr ?? list.stdout ?? '').trim()
    return {
      ok: false,
      reason: `list-keychains 读取失败，已中止写入搜索列表（避免覆盖登录/iCloud）: ${hint.slice(0, 200)}`
    }
  }
  const paths = (list.stdout ?? '')
    .split(/\r?\n/u)
    .map(line => normalizeKeychainPath(line))
    .filter(Boolean)
  return { ok: true, paths }
}

/**
 * @param {string} kcPath
 * @param {string[]} existing
 * @returns {string[]}
 */
function buildSearchListWithYiveno(kcPath, existing) {
  const normalizedKc = normalizeKeychainPath(kcPath)
  const withoutDup = existing.filter(p => normalizeKeychainPath(p) !== normalizedKc)
  return [...withoutDup, normalizedKc]
}

/**
 * @returns {{ ok: true } | { ok: false, reason: string }}
 */
export function ensureYivenoKeychainReady() {
  const kcPath = yivenoKeychainPath()

  if (!yivenoKeychainExists()) {
    const create = spawnSync('security', ['create-keychain', '-p', '', kcPath], {
      encoding: 'utf8'
    })
    if (create.status !== 0) {
      const hint = (create.stderr ?? create.stdout ?? '').trim()
      return {
        ok: false,
        reason: `create-keychain failed（若系统要求独立密码，请在「钥匙串访问」中手动新建「yiveno」并设与登录项同步策略）: ${hint.slice(0, 200)}`
      }
    }
    spawnSync('security', ['set-keychain-settings', kcPath], { stdio: 'ignore' })
  }

  const unlock = spawnSync('security', ['unlock-keychain', '-p', '', kcPath], { stdio: 'ignore' })
  if (unlock.status !== 0) {
    return {
      ok: false,
      reason:
        'unlock-keychain failed：请在「钥匙串访问」打开 yiveno 钥匙串并允许终端/Node 访问，或执行 bun run env:keychain:bootstrap'
    }
  }

  const listed = readUserKeychainSearchList()
  if (!listed.ok) {
    return listed
  }

  const normalizedKc = normalizeKeychainPath(kcPath)
  const alreadyInList = listed.paths.some(p => normalizeKeychainPath(p) === normalizedKc)
  if (!alreadyInList) {
    const searchOrder = buildSearchListWithYiveno(kcPath, listed.paths)
    const set = spawnSync('security', ['list-keychains', '-d', 'user', '-s', ...searchOrder], {
      encoding: 'utf8'
    })
    if (set.status !== 0) {
      const hint = (set.stderr ?? set.stdout ?? '').trim()
      return {
        ok: false,
        reason: `list-keychains -s failed（无法加入搜索列表）: ${hint.slice(0, 200)}`
      }
    }
  }

  return { ok: true }
}
