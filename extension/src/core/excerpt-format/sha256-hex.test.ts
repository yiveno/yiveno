/**
 * SHA-256 hex：已知向量（与 Uint8Array.toHex 小写输出同口径）。
 */

import { describe, expect, it } from 'vitest'

import { sha256HexOfBytes, sha256HexOfString } from '@/core/excerpt-format/sha256-hex'

describe('sha256Hex', () => {
  it('空串 / abc 已知向量（FIPS 180-4）', async () => {
    expect(await sha256HexOfString('')).toBe(
      'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855'
    )
    expect(await sha256HexOfString('abc')).toBe(
      'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad'
    )
  })

  it('字节输入与字符串同文一致', async () => {
    const bytes = new TextEncoder().encode('abc')
    expect(await sha256HexOfBytes(bytes)).toBe(await sha256HexOfString('abc'))
  })
})
