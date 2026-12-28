/**
 * Markdown 按节拆条契约：真实形态（标题+引用+来源行）；
 * md-50 → 50；mixed → 7 新增 + 失败件；无结构纯文本单条不回归。
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

import { describe, expect, it } from 'vitest'

import { IMPORT_MAX_TEXT_CHARS } from '@/core/import/import-limits'
import {
  markdownBodyHasStructure,
  parseMarkdownImport,
  splitMarkdownSectionsByHeading
} from '@/core/import/markdown'
import { parseImportFile } from '@/core/import/sniff-and-parse'

const mdSrc = readFileSync(resolve(import.meta.dirname, 'markdown.ts'), 'utf8')
const sniffSrc = readFileSync(resolve(import.meta.dirname, 'sniff-and-parse.ts'), 'utf8')

function clipSection(n: number, opts?: { empty?: boolean; huge?: boolean }): string {
  if (opts?.empty) {
    return `# Empty ${n}\nSource: https://example.com/empty/${n}\n`
  }
  const body = opts?.huge ? 'H'.repeat(IMPORT_MAX_TEXT_CHARS + 8) : `Body quote ${n}`
  return `# Title ${n}
> ${body}
Source: https://example.com/${n}
`
}

function md50Sample(): string {
  return Array.from({ length: 50 }, (_, i) => clipSection(i + 1)).join('\n')
}

function mixedSample(): string {
  const parts = [
    ...Array.from({ length: 7 }, (_, i) => clipSection(i + 1)),
    clipSection(8, { empty: true }),
    clipSection(9, { huge: true })
  ]
  return parts.join('\n')
}

const PLAIN_SAMPLE = `只有一段连续散文
没有标题引用列表或分隔线
整文件应保持一条
`

describe('Markdown 按节拆条契约', () => {
  it('源码：按节合并标题/引用/来源；空节 empty；超长 too_large；sniff 合并 skipped', () => {
    expect(mdSrc).toContain('splitMarkdownSectionsByHeading')
    expect(mdSrc).toContain('materializeHeadedSection')
    expect(mdSrc).toContain("reason: 'too_large'")
    expect(mdSrc).toContain("reason: 'empty'")
    expect(mdSrc).toContain('SOURCE_LINE_RE')
    expect(sniffSrc).toContain('md.skipped')
    expect(sniffSrc).toContain('禁整文件回落')
  })

  it('md-50 真实形态（标题+引用+来源行）→ 50 条', () => {
    const text = md50Sample()
    expect(markdownBodyHasStructure(text)).toBe(true)
    const sections = splitMarkdownSectionsByHeading(text)
    expect(sections.drafts).toHaveLength(50)
    expect(sections.emptyOriginIndexes).toHaveLength(0)
    const r = parseMarkdownImport(text, 'md-50.md')
    expect(r.candidates).toHaveLength(50)
    expect(r.skipped).toHaveLength(0)
    expect(r.candidates[0]?.title).toBe('Title 1')
    expect(r.candidates[0]?.text).toBe('Body quote 1')
    expect(r.candidates[0]?.sourceUrl).toBe('https://example.com/1')
    expect(r.candidates[49]?.title).toBe('Title 50')
    expect(r.candidates[49]?.sourceUrl).toBe('https://example.com/50')
    expect(r.candidates.every(c => c.originPath.startsWith('md-50.md#'))).toBe(true)
  })

  it('mixed：7 新增 + 空节失败 + 超长失败', async () => {
    const text = mixedSample()
    const r = parseMarkdownImport(text, 'mixed.md')
    expect(r.candidates).toHaveLength(7)
    expect(r.skipped.filter(s => s.reason === 'empty').length).toBeGreaterThanOrEqual(1)
    expect(r.skipped.some(s => s.reason === 'too_large')).toBe(true)
    expect(r.candidates.map(c => c.title)).toEqual([
      'Title 1',
      'Title 2',
      'Title 3',
      'Title 4',
      'Title 5',
      'Title 6',
      'Title 7'
    ])
    expect(r.candidates[0]?.text).toBe('Body quote 1')
    expect(r.candidates[0]?.sourceUrl).toBe('https://example.com/1')

    const file = await parseImportFile({
      fileName: 'mixed.md',
      bytes: new TextEncoder().encode(text)
    })
    expect(file.candidates).toHaveLength(7)
    expect(file.skipped.some(s => s.reason === 'empty')).toBe(true)
    expect(file.skipped.some(s => s.reason === 'too_large')).toBe(true)
  })

  it('无结构纯文本整文件一条不回归', async () => {
    expect(markdownBodyHasStructure(PLAIN_SAMPLE)).toBe(false)
    const r = parseMarkdownImport(PLAIN_SAMPLE, 'folder/plain-note.md')
    expect(r.candidates).toHaveLength(1)
    expect(r.skipped).toHaveLength(0)
    expect(r.candidates[0]?.originPath).toBe('folder/plain-note.md')
    expect(r.candidates[0]?.title).toBe('plain-note')
    expect(r.candidates[0]?.text).toContain('整文件应保持一条')

    const file = await parseImportFile({
      fileName: 'plain.txt',
      bytes: new TextEncoder().encode(PLAIN_SAMPLE)
    })
    expect(file.detectedFormat).toBe('plain_text')
    expect(file.candidates).toHaveLength(1)
  })
})
