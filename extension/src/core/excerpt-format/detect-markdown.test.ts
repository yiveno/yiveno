import { describe, expect, it } from 'vitest'

import { detectMarkdown } from '@/core/excerpt-format/detect-markdown'

/** 全元素 Markdown 样本（标题/粗体/列表/表格/链接/围栏等）。 */
export const FULL_MARKDOWN_SAMPLE = [
  '# Title here',
  '',
  'This has **bold** and a [link](https://example.com/path).',
  '',
  '- first item',
  '- second item',
  '',
  '| Col A | Col B |',
  '| ----- | ----- |',
  '| a     | b     |',
  '',
  '```ts',
  'const x = 1',
  '```',
  '',
  '> quoted line'
].join('\n')

describe('detectMarkdown', () => {
  it('全元素 Markdown 样本 → 真', () => {
    expect(detectMarkdown(FULL_MARKDOWN_SAMPLE)).toBe(true)
  })

  it('纯文本多段 → 否', () => {
    expect(
      detectMarkdown(
        ['Just a paragraph.', '', 'Another paragraph with numbers 3.14 and words.'].join('\n')
      )
    ).toBe(false)
  })

  it('井号 hashtag 开头（无空格）→ 否', () => {
    expect(detectMarkdown('#hashtag trending topic\nmore plain text here')).toBe(false)
  })

  it('小数 3.14 不得触发列表 → 否', () => {
    expect(detectMarkdown('The value is 3.14 approximately.\nStill plain.')).toBe(false)
  })

  it('单个列表行 → 否', () => {
    expect(detectMarkdown('- only one bullet line\nplain after')).toBe(false)
  })

  it('captureEntry=region_capture 无图 Markdown 形貌仍恒否', () => {
    expect(detectMarkdown(FULL_MARKDOWN_SAMPLE, 'region_capture')).toBe(false)
  })

  it('围栏强信号单独 → 真', () => {
    expect(detectMarkdown('plain\n```\ncode\n```\nplain')).toBe(true)
  })

  it('表格强信号单独 → 真', () => {
    expect(detectMarkdown(['| a | b |', '| --- | --- |', '| 1 | 2 |'].join('\n'))).toBe(true)
  })

  it('行首单个数字不得触发', () => {
    expect(detectMarkdown('1 alone on a line\nstill plain prose')).toBe(false)
  })

  it('单张可解析 http(s) 图片 → 真', () => {
    expect(detectMarkdown('![diagram](https://cdn.example.com/a.png)')).toBe(true)
  })

  it('单个普通链接仍为假（不放宽到单链接触发）', () => {
    expect(detectMarkdown('See [docs](https://example.com/path) for more.')).toBe(false)
  })

  it('region_capture 含可解析图片 → 真（详情须能投影图，禁止静默丢图）', () => {
    expect(detectMarkdown('![diagram](https://cdn.example.com/a.png)', 'region_capture')).toBe(true)
  })

  it('region_capture 无图纯文本仍恒否', () => {
    expect(detectMarkdown('## Title\n\n- a\n- b', 'region_capture')).toBe(false)
  })

  it('ATX 标题行 ≥3 为强信号 → 真', () => {
    expect(detectMarkdown(['# A', '## B', '### C'].join('\n'))).toBe(true)
  })

  it('ATX 标题行仅 2 条仍须凑其它类信号', () => {
    expect(detectMarkdown(['# A', '## B', '', 'plain prose only'].join('\n'))).toBe(false)
  })

  it('region_capture 多 ATX 无图仍恒否', () => {
    expect(detectMarkdown(['# A', '## B', '### C'].join('\n'), 'region_capture')).toBe(false)
  })
})
