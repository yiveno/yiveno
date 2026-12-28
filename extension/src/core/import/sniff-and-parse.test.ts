import { buildZipStore, crc32 } from '@/core/common/zip-store'
import { deflateRawSync } from 'node:zlib'
import { buildImportDedupeKey } from '@/core/import/dedupe-key'
import { decodeImportText } from '@/core/import/decode-import-text'
import { parseMarkdownImport } from '@/core/import/markdown'
import { parseCsvImport, parseJsonImport } from '@/core/import/tabular'
import { detectBookmarkHtml, parseGenericHtmlImport } from '@/core/import/html'
import { parseImportFile } from '@/core/import/sniff-and-parse'
import { IMPORT_MAX_CANDIDATES, IMPORT_MAX_TEXT_CHARS } from '@/core/import/import-limits'
const enc = new TextEncoder()

/** vitest：造 deflate ZIP fixture（method=8）。 */
async function buildZipDeflateAsync(
  entries: ReadonlyArray<{ path: string; bytes: Uint8Array }>
): Promise<Uint8Array> {
  const encoder = new TextEncoder()
  type Prepared = {
    nameBytes: Uint8Array
    compressed: Uint8Array
    uncompressedSize: number
    checksum: number
    localHeaderOffset: number
  }
  const prepared: Prepared[] = []
  let offset = 0
  for (const entry of entries) {
    const nameBytes = encoder.encode(entry.path)
    const data = entry.bytes
    const compressed = deflateRawSync(data)
    const checksum = crc32(data)
    prepared.push({
      nameBytes,
      compressed: new Uint8Array(compressed),
      uncompressedSize: data.byteLength,
      checksum,
      localHeaderOffset: offset
    })
    offset += 30 + nameBytes.length + compressed.byteLength
  }
  const centralOffset = offset
  let centralSize = 0
  for (const p of prepared) {
    centralSize += 46 + p.nameBytes.length
  }
  const total = centralOffset + centralSize + 22
  const out = new Uint8Array(total)
  const view = new DataView(out.buffer)
  const gpFlag = 0x0800
  let cursor = 0
  for (const p of prepared) {
    view.setUint32(cursor, 0x04034b50, true)
    view.setUint16(cursor + 4, 20, true)
    view.setUint16(cursor + 6, gpFlag, true)
    view.setUint16(cursor + 8, 8, true)
    view.setUint16(cursor + 10, 0, true)
    view.setUint16(cursor + 12, 0, true)
    view.setUint32(cursor + 14, p.checksum, true)
    view.setUint32(cursor + 18, p.compressed.byteLength, true)
    view.setUint32(cursor + 22, p.uncompressedSize, true)
    view.setUint16(cursor + 26, p.nameBytes.length, true)
    view.setUint16(cursor + 28, 0, true)
    out.set(p.nameBytes, cursor + 30)
    out.set(p.compressed, cursor + 30 + p.nameBytes.length)
    cursor += 30 + p.nameBytes.length + p.compressed.byteLength
  }
  for (const p of prepared) {
    view.setUint32(cursor, 0x02014b50, true)
    view.setUint16(cursor + 4, 20, true)
    view.setUint16(cursor + 6, 20, true)
    view.setUint16(cursor + 8, gpFlag, true)
    view.setUint16(cursor + 10, 8, true)
    view.setUint16(cursor + 12, 0, true)
    view.setUint16(cursor + 14, 0, true)
    view.setUint32(cursor + 16, p.checksum, true)
    view.setUint32(cursor + 20, p.compressed.byteLength, true)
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
  view.setUint16(cursor + 8, entries.length, true)
  view.setUint16(cursor + 10, entries.length, true)
  view.setUint32(cursor + 12, centralSize, true)
  view.setUint32(cursor + 16, centralOffset, true)
  return out
}

describe('markdown import', () => {
  it('frontmatter + 标题节：标题/散文正文/FM 来源合并', () => {
    const md = `---
title: FM Title
url: https://example.com/a
created: 2020-01-15
tags: alpha, beta
author: Ada
---
# Ignored H1
Body line one.
`
    const r = parseMarkdownImport(md, 'notes/clip.md')
    expect(r.candidates).toHaveLength(1)
    const c = r.candidates[0]
    expect(c?.title).toBe('Ignored H1')
    expect(c?.sourceUrl).toBe('https://example.com/a')
    expect(c?.tags).toEqual(expect.arrayContaining(['alpha', 'beta']))
    expect(c?.createdAt).toMatch(/2020-01-15/)
    expect(c?.text).toBe('Body line one.')
  })

  it('标题+引用+来源行同节合并', () => {
    const md = `# 主标题\n> 引用正文\n来源：https://example.com/x\n`
    const r = parseMarkdownImport(md, 'x.md')
    expect(r.candidates).toHaveLength(1)
    expect(r.candidates[0]?.title).toBe('主标题')
    expect(r.candidates[0]?.text).toBe('引用正文')
    expect(r.candidates[0]?.sourceUrl).toBe('https://example.com/x')
  })

  it('无结构无标题用文件名', () => {
    const r = parseMarkdownImport('只有正文', 'folder/my-note.md')
    expect(r.candidates).toHaveLength(1)
    expect(r.candidates[0]?.title).toBe('my-note')
  })
})

describe('decodeImportText GB18030', () => {
  it('严格 UTF-8 失败回退 GB18030', () => {
    const bytes = new Uint8Array([0xd6, 0xd0, 0xce, 0xc4])
    expect(decodeImportText(bytes)).toBe('中文')
  })
})

describe('tabular import', () => {
  it('CSV 引号内逗号与中文表头', () => {
    const csv = `标题,正文,链接
"Hello, world",摘录内容,https://a.com
`
    const rows = parseCsvImport(csv, 'f.csv')
    expect(rows).toHaveLength(1)
    expect(rows[0]?.title).toBe('Hello, world')
    expect(rows[0]?.text).toBe('摘录内容')
    expect(rows[0]?.sourceUrl).toBe('https://a.com')
  })

  it('无表头 CSV 按特征映射', () => {
    const csv = `https://b.com,短,这是一段更长的正文内容用于映射`
    const rows = parseCsvImport(csv, 'bare.csv')
    expect(rows[0]?.sourceUrl).toBe('https://b.com')
    expect(rows[0]?.text).toContain('更长的正文')
  })

  it('JSON 顶层数组', () => {
    const json = JSON.stringify([
      { title: 'T', content: 'C', url: 'https://x' },
      { heading: 'H', body: 'B' }
    ])
    const rows = parseJsonImport(json, 'a.json')
    expect(rows).toHaveLength(2)
    expect(rows[0]?.text).toBe('C')
  })

  it('JSON 嵌套对象数组', () => {
    const json = JSON.stringify({
      meta: { v: 1 },
      data: { items: [{ excerpt: 'E1' }, { excerpt: 'E2' }] }
    })
    const rows = parseJsonImport(json, 'nested.json')
    expect(rows).toHaveLength(2)
    expect(rows[0]?.text).toBe('E1')
  })

  it('JSON 字符串数组', () => {
    const rows = parseJsonImport(JSON.stringify(['line-a', 'line-b']), 'arr.json')
    expect(rows.map(r => r.text)).toEqual(['line-a', 'line-b'])
  })
})

describe('html import', () => {
  it('书签 HTML 识别计数', () => {
    const html = `<!DOCTYPE NETSCAPE-Bookmark-file-1>
<DL><p>
<DT><A HREF="https://a.com" ADD_DATE="1">A</A>
<DT><A HREF="https://b.com" ADD_DATE="2">B</A>
`
    expect(detectBookmarkHtml(html)?.bookmarkCount).toBe(2)
  })

  it('通用 HTML 提取', () => {
    const html = `<html><head>
<title>Page T</title>
<link rel="canonical" href="https://canon.example" />
<script>ignore()</script>
</head><body><p>Hello <b>world</b></p></body></html>`
    const c = parseGenericHtmlImport(html, 'p.html')
    expect(c?.title).toBe('Page T')
    expect(c?.sourceUrl).toBe('https://canon.example')
    expect(c?.text).toContain('Hello world')
  })
})

describe('dedupe key', () => {
  it('同内容同键', () => {
    const a = buildImportDedupeKey('hello world', 'https://a.com')
    const b = buildImportDedupeKey('hello   world', 'https://a.com/')
    expect(a).toBe(b)
  })

  it('同内容异来源异键', () => {
    const a = buildImportDedupeKey('same', 'https://a.com')
    const b = buildImportDedupeKey('same', 'https://b.com')
    expect(a).not.toBe(b)
  })
})

describe('parseImportFile', () => {
  it('未知文本降级候选', async () => {
    const r = await parseImportFile({
      fileName: 'memo.txt',
      bytes: enc.encode('随便一段文字\n')
    })
    expect(r.kind).toBe('candidates')
    expect(r.candidates[0]?.text).toContain('随便一段文字')
  })

  it('二进制跳过', async () => {
    const bytes = new Uint8Array(200).fill(0)
    const r = await parseImportFile({ fileName: 'blob.bin', bytes })
    expect(r.candidates).toHaveLength(0)
    expect(r.skipped[0]?.reason).toBe('binary')
  })

  it('空文件抛错', async () => {
    await expect(
      parseImportFile({ fileName: 'empty.txt', bytes: new Uint8Array() })
    ).rejects.toThrow(/import_empty/)
  })

  it('书签 HTML 整体识别', async () => {
    const html = `<!DOCTYPE NETSCAPE-Bookmark-file-1><DL><DT><A HREF="https://z">Z</A>`
    const r = await parseImportFile({ fileName: 'bookmarks.html', bytes: enc.encode(html) })
    expect(r.kind).toBe('bookmark_html')
    expect(r.bookmarkCount).toBe(1)
  })

  it('ZIP 混合：正文、附件、嵌套、路径穿越', async () => {
    const zip = buildZipStore([
      { path: 'note.md', bytes: enc.encode('# Z\n\nzip body') },
      { path: 'pics/a.png', bytes: enc.encode('PNG') },
      { path: 'inner.zip', bytes: enc.encode('PK') },
      { path: '../evil.txt', bytes: enc.encode('nope') },
      { path: '__MACOSX/._note.md', bytes: enc.encode('noise') }
    ])
    const r = await parseImportFile({ fileName: 'mix.zip', bytes: zip })
    expect(r.candidates.some(c => c.text.includes('zip body'))).toBe(true)
    const reasons = new Set(r.skipped.map(s => s.reason))
    expect(reasons.has('attachment')).toBe(true)
    expect(reasons.has('nested_archive')).toBe(true)
    expect(reasons.has('path_traversal')).toBe(true)
    expect(r.skipped.some(s => s.path.includes('__MACOSX'))).toBe(false)
  })

  it('ZIP deflate 条目', async () => {
    const zip = await buildZipDeflateAsync([
      { path: 'deflated.txt', bytes: enc.encode('deflate ok\n') }
    ])
    const r = await parseImportFile({ fileName: 'd.zip', bytes: zip })
    expect(r.candidates[0]?.text).toContain('deflate ok')
  })

  it('超限跳过不整批失败', async () => {
    const huge = 'x'.repeat(IMPORT_MAX_TEXT_CHARS + 10)
    const r = await parseImportFile({
      fileName: 'big.txt',
      bytes: enc.encode(huge)
    })
    expect(r.candidates).toHaveLength(0)
    expect(r.skipped.some(s => s.reason === 'too_large')).toBe(true)
  })

  it('候选条数护栏', async () => {
    const lines = Array.from({ length: IMPORT_MAX_CANDIDATES + 5 }, (_, i) => `line${i}`).join('\n')
    const csv = `正文\n${lines}`
    const r = await parseImportFile({ fileName: 'many.csv', bytes: enc.encode(csv) })
    expect(r.candidates.length).toBe(IMPORT_MAX_CANDIDATES)
    expect(r.skipped.some(s => s.reason === 'too_large')).toBe(true)
  })
})
