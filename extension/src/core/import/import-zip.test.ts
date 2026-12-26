import { deflateRawSync } from 'node:zlib'
import { describe, expect, it } from 'vitest'

import { crc32 } from '@/core/common/zip-store'
import { readZipStoreAsync } from '@/core/import/import-zip'

const enc = new TextEncoder()

/** 混合 method=0(store) + method=8(deflate) 的 ZIP fixture。 */
function buildMixedStoreDeflateZip(
  entries: ReadonlyArray<{ path: string; bytes: Uint8Array; method: 0 | 8 }>
): Uint8Array {
  type Prepared = {
    nameBytes: Uint8Array
    payload: Uint8Array
    uncompressedSize: number
    checksum: number
    method: 0 | 8
    localHeaderOffset: number
  }
  const prepared: Prepared[] = []
  let offset = 0
  for (const entry of entries) {
    const nameBytes = enc.encode(entry.path)
    const uncompressed = entry.bytes
    const payload =
      entry.method === 8
        ? new Uint8Array(deflateRawSync(uncompressed))
        : new Uint8Array(uncompressed)
    prepared.push({
      nameBytes,
      payload,
      uncompressedSize: uncompressed.byteLength,
      checksum: crc32(uncompressed),
      method: entry.method,
      localHeaderOffset: offset
    })
    offset += 30 + nameBytes.length + payload.byteLength
  }
  const centralOffset = offset
  let centralSize = 0
  for (const p of prepared) {
    centralSize += 46 + p.nameBytes.length
  }
  const out = new Uint8Array(centralOffset + centralSize + 22)
  const view = new DataView(out.buffer)
  const gpFlag = 0x0800
  let cursor = 0
  for (const p of prepared) {
    view.setUint32(cursor, 0x04034b50, true)
    view.setUint16(cursor + 4, 20, true)
    view.setUint16(cursor + 6, gpFlag, true)
    view.setUint16(cursor + 8, p.method, true)
    view.setUint16(cursor + 10, 0, true)
    view.setUint16(cursor + 12, 0, true)
    view.setUint32(cursor + 14, p.checksum, true)
    view.setUint32(cursor + 18, p.payload.byteLength, true)
    view.setUint32(cursor + 22, p.uncompressedSize, true)
    view.setUint16(cursor + 26, p.nameBytes.length, true)
    view.setUint16(cursor + 28, 0, true)
    out.set(p.nameBytes, cursor + 30)
    out.set(p.payload, cursor + 30 + p.nameBytes.length)
    cursor += 30 + p.nameBytes.length + p.payload.byteLength
  }
  for (const p of prepared) {
    view.setUint32(cursor, 0x02014b50, true)
    view.setUint16(cursor + 4, 20, true)
    view.setUint16(cursor + 6, 20, true)
    view.setUint16(cursor + 8, gpFlag, true)
    view.setUint16(cursor + 10, p.method, true)
    view.setUint16(cursor + 12, 0, true)
    view.setUint16(cursor + 14, 0, true)
    view.setUint32(cursor + 16, p.checksum, true)
    view.setUint32(cursor + 20, p.payload.byteLength, true)
    view.setUint32(cursor + 24, p.uncompressedSize, true)
    view.setUint16(cursor + 28, p.nameBytes.length, true)
    view.setUint16(cursor + 30, 0, true)
    view.setUint16(cursor + 32, 0, true)
    view.setUint16(cursor + 34, 0, true)
    view.setUint16(cursor + 36, 0, true)
    view.setUint32(cursor + 38, 0, true)
    view.setUint32(cursor + 42, p.localHeaderOffset, true)
    out.set(p.nameBytes, cursor + 46)
    cursor += 46 + p.nameBytes.length
  }
  view.setUint32(cursor, 0x06054b50, true)
  view.setUint16(cursor + 4, 0, true)
  view.setUint16(cursor + 6, 0, true)
  view.setUint16(cursor + 8, prepared.length, true)
  view.setUint16(cursor + 10, prepared.length, true)
  view.setUint32(cursor + 12, centralSize, true)
  view.setUint32(cursor + 16, centralOffset, true)
  view.setUint16(cursor + 20, 0, true)
  return out
}

describe('readZipStoreAsync · 混合 store+deflate', () => {
  it('md deflate + csv store 可解压出两份正文', async () => {
    const md = enc.encode('# Mixed\n\ndeflate body\n')
    const csv = enc.encode('正文\nstore body\n')
    const zip = buildMixedStoreDeflateZip([
      { path: 'note.md', bytes: md, method: 8 },
      { path: 'rows.csv', bytes: csv, method: 0 }
    ])
    expect(zip.byteLength).toBeGreaterThan(100)
    expect(zip.byteLength).toBeLessThan(2000)

    const entries = await readZipStoreAsync(zip)
    expect(entries).toHaveLength(2)
    const byPath = new Map(entries.map(e => [e.path, e]))
    expect(new TextDecoder().decode(byPath.get('note.md')!.bytes)).toContain('deflate body')
    expect(new TextDecoder().decode(byPath.get('rows.csv')!.bytes)).toContain('store body')
  })
})
