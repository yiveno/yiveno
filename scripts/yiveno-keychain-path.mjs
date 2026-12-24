/**
 * Yiveno 专属钥匙串路径（不落库、不进 git）。
 */

import { existsSync } from 'node:fs'
import { homedir } from 'node:os'
import path from 'node:path'

export const YIVENO_KEYCHAIN_FILENAME = 'yiveno.keychain-db'

/** @returns {string} 绝对路径 */
export function yivenoKeychainPath() {
  const override = process.env.YIVENO_KEYCHAIN_PATH?.trim()
  if (override) return path.resolve(override)
  return path.join(homedir(), 'Library', 'Keychains', YIVENO_KEYCHAIN_FILENAME)
}

export function loginKeychainPath() {
  return path.join(homedir(), 'Library', 'Keychains', 'login.keychain-db')
}

/** @returns {boolean} */
export function yivenoKeychainExists() {
  return existsSync(yivenoKeychainPath())
}
