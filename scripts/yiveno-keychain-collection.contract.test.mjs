/**
 * Yiveno 专属钥匙串集合：路径、脚本入口、读写指定 -k。
 */

import fs from 'node:fs'
import { describe, expect, test } from 'bun:test'
import path from 'node:path'

import { YIVENO_KEYCHAIN_FILENAME, yivenoKeychainPath } from './yiveno-keychain-path.mjs'

describe('yiveno-keychain-collection', () => {
  test('默认路径在 ~/Library/Keychains/yiveno.keychain-db', () => {
    const p = yivenoKeychainPath()
    expect(p.endsWith(YIVENO_KEYCHAIN_FILENAME)).toBe(true)
    expect(p).toContain(`${path.sep}Library${path.sep}Keychains${path.sep}`)
  })

  test('package 提供 bootstrap 与 collect-migrate', () => {
    const pkg = JSON.parse(
      fs.readFileSync(path.join(import.meta.dirname, '..', 'package.json'), 'utf8')
    )
    expect(pkg.scripts['env:keychain:bootstrap']).toBeDefined()
    expect(pkg.scripts['env:keychain:collect-migrate']).toBeDefined()
  })

  test('dev-secrets-keychain 读写带 -k 专属路径', () => {
    const raw = fs.readFileSync(path.join(import.meta.dirname, 'dev-secrets-keychain.mjs'), 'utf8')
    expect(raw).toContain('yivenoKeychainPath')
    expect(raw).toContain('yivenoKeychainPath()')
    expect(raw).toMatch(/add-generic-password[\s\S]*-U',\s*kc/u)
    expect(raw).toContain('ensureYivenoKeychainReady')
  })

  test('bootstrap 读取搜索列表失败时不 -s，追加时保留原有再挂 yiveno', () => {
    const raw = fs.readFileSync(
      path.join(import.meta.dirname, 'yiveno-keychain-bootstrap.mjs'),
      'utf8'
    )
    expect(raw).toContain('readUserKeychainSearchList')
    expect(raw).toContain('已中止写入搜索列表')
    expect(raw).toContain('buildSearchListWithYiveno')
    expect(raw).toMatch(/\[\.\.\.withoutDup,\s*normalizedKc\]/u)
  })
})
