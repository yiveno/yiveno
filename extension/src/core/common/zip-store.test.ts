import { describe, expect, it } from 'vitest'

import {
  buildZipDeflateAsync,
  buildZipStore,
  crc32,
  readZipStore,
  readZipStoreAsync
} from '@/core/common/zip-store'

describe('zip-store', () => {
  it('CRC32 已知向量', () => {
    // "123456789" → 0xcbf43926
    const bytes = new TextEncoder().encode('123456789')
    expect(crc32(bytes)).toBe(0xcbf43926)
  })

  it('多文件 + UTF-8 文件名往返字节一致', () => {
    const a = new TextEncoder().encode('# hello\n')
    const b = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
    const zip = buildZipStore([
      { path: 'export.md', bytes: a },
      { path: 'assets/中文图.png', bytes: b }
    ])
    const entries = readZipStore(zip)
    expect(entries.map(e => e.path)).toEqual(['export.md', 'assets/中文图.png'])
    expect(Array.from(entries[0]!.bytes)).toEqual(Array.from(a))
    expect(Array.from(entries[1]!.bytes)).toEqual(Array.from(b))
    expect(entries[0]!.crc32).toBe(crc32(a))
    expect(entries[1]!.crc32).toBe(crc32(b))
  })

  it('deflate-raw 异步往返', async () => {
    const a = new TextEncoder().encode('# hello deflate\n'.repeat(40))
    const zip = await buildZipDeflateAsync([{ path: 'export.md', bytes: a }])
    const entries = await readZipStoreAsync(zip)
    expect(entries.map(e => e.path)).toEqual(['export.md'])
    expect(Array.from(entries[0]!.bytes)).toEqual(Array.from(a))
  })

  it('空条目抛错', () => {
    expect(() => buildZipStore([])).toThrow(/zip_store_empty/)
  })
})
