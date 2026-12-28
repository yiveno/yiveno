/**
 * Markdown 按节拆条契约：真实形态（标题+引用+来源行）；
 * md-50 → 50；真机 mixed → 7 新增 + 2 失败（empty + too_large@5000）；无结构纯文本单条不回归。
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
const limitsSrc = readFileSync(resolve(import.meta.dirname, 'import-limits.ts'), 'utf8')

const MIXED_FIXTURE_PATH = resolve(import.meta.dirname, 'fixtures/import-test-mixed-failures.md')
const MIXED_FIXTURE = readFileSync(MIXED_FIXTURE_PATH, 'utf8')

function clipSection(n: number): string {
  return `# Title ${n}
> Body quote ${n}
Source: https://example.com/${n}
`
}

function md50Sample(): string {
  return Array.from({ length: 50 }, (_, i) => clipSection(i + 1)).join('\n')
}

const PLAIN_SAMPLE = `只有一段连续散文
没有标题引用列表或分隔线
整文件应保持一条
`

describe('Markdown 按节拆条契约', () => {
  it('源码：按节合并标题/引用/来源；空节 empty；≥5000 too_large；sniff 合并 skipped', () => {
    expect(mdSrc).toContain('splitMarkdownSectionsByHeading')
    expect(mdSrc).toContain('materializeHeadedSection')
    expect(mdSrc).toContain("reason: 'too_large'")
    expect(mdSrc).toContain("reason: 'empty'")
    expect(mdSrc).toContain('SOURCE_LINE_RE')
    expect(mdSrc).toContain('>= IMPORT_MAX_TEXT_CHARS')
    expect(sniffSrc).toContain('md.skipped')
    expect(sniffSrc).toContain('禁整文件回落')
    expect(sniffSrc).toContain('>= IMPORT_MAX_TEXT_CHARS')
    expect(limitsSrc).toContain('IMPORT_MAX_TEXT_CHARS = 5000')
    expect(IMPORT_MAX_TEXT_CHARS).toBe(5000)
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

  it('真机 mixed：7 新增 + 2 失败（空节 empty + 5000 字 too_large）', async () => {
    expect(MIXED_FIXTURE).toContain('## 空条目')
    expect(MIXED_FIXTURE).toContain('## 超长条目')

    const r = parseMarkdownImport(MIXED_FIXTURE, 'import-test-mixed-failures.md')
    expect(r.candidates).toHaveLength(7)
    expect(r.skipped).toHaveLength(2)
    expect(r.skipped.filter(s => s.reason === 'empty')).toHaveLength(1)
    expect(r.skipped.filter(s => s.reason === 'too_large')).toHaveLength(1)
    expect(r.candidates.map(c => c.title)).toEqual([
      '正常1',
      '正常2',
      '正常3',
      '正常4',
      '正常5',
      '正常6',
      '正常7'
    ])
    expect(r.candidates[0]?.text).toContain('测试划重点 001')
    // 真机超长节正文恰 5000 字 → 必须 too_large，不得入库
    const oversizeSkipped = r.skipped.find(s => s.reason === 'too_large')
    expect(oversizeSkipped?.path).toContain('#9')

    const file = await parseImportFile({
      fileName: 'import-test-mixed-failures.md',
      bytes: new TextEncoder().encode(MIXED_FIXTURE)
    })
    expect(file.candidates).toHaveLength(7)
    expect(file.skipped).toHaveLength(2)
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
