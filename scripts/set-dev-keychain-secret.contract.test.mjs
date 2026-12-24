/**
 * env:keychain:set stdin：交互一行与管道两种读法。
 */

import { Readable } from 'node:stream'

import { describe, expect, test } from 'bun:test'

import { readKeychainSetValue, readOneLineFromStream } from './keychain-set-read-stdin.mjs'

describe('keychain-set-read-stdin', () => {
  test('管道：stdin 文本剥末尾换行', async () => {
    const value = await readKeychainSetValue({ isTTY: false, stdinText: 'from-pipe\n' })
    expect(value).toBe('from-pipe')
  })

  test('管道：保留中间换行（成组多行 secret）', async () => {
    const value = await readKeychainSetValue({ isTTY: false, stdinText: 'line1\nline2\n' })
    expect(value).toBe('line1\nline2')
  })

  test('交互：读一行到 Enter', async () => {
    const input = Readable.from(['paste-value\r\n'])
    const line = await readOneLineFromStream(input)
    expect(line).toBe('paste-value')
  })

  test('set 脚本接入 readKeychainSetValue', async () => {
    const setRaw = await Bun.file(
      new URL('./set-dev-keychain-secret.mjs', import.meta.url).pathname
    ).text()
    const readRaw = await Bun.file(
      new URL('./keychain-set-read-stdin.mjs', import.meta.url).pathname
    ).text()
    expect(setRaw).toContain('readKeychainSetValue')
    expect(readRaw).toContain('请粘贴密钥值')
  })
})
