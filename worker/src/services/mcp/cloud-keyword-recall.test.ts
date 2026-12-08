import { describe, expect, test } from 'bun:test'

import {
  renderMcpDetailExportMarkdown,
  tokenizeMcpClue,
  type McpCloudDetailExport
} from './cloud-keyword-recall'

describe('tokenizeMcpClue', () => {
  test('拆出小写 token 并去重', () => {
    expect(tokenizeMcpClue('Deploy Checklist deploy')).toEqual(['deploy', 'checklist'])
  })

  test('忽略过短片段', () => {
    expect(tokenizeMcpClue('a to i')).toEqual(['to'])
  })

  test('标点与连字符当作分隔', () => {
    expect(tokenizeMcpClue('foo-bar, baz!')).toEqual(['foo', 'bar', 'baz'])
  })

  test('纯中文无线丁 token → 空数组（已知缺陷：本批不修 tokenize）', () => {
    // 特征化：分词仅保留 [a-z0-9]{2,}；纯中文线索会得到 []，云端 MCP 因而无命中。
    expect(tokenizeMcpClue('部署清单')).toEqual([])
    expect(tokenizeMcpClue('找那篇关于部署的文章')).toEqual([])
  })
})

describe('renderMcpDetailExportMarkdown', () => {
  test('渲染摘录与书签结构', () => {
    const pack: McpCloudDetailExport = {
      version: 1,
      exportedAt: '2026-12-01T12:00:00.000Z',
      items: [
        {
          id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1',
          type: 'text_excerpt',
          createdAt: '2026-08-01T00:00:00.000Z',
          sourceUrl: 'https://docs.example.com/deploy',
          selectedText: 'Ship the checklist first',
          pageTitle: 'Deploy guide',
          domain: 'docs.example.com',
          note: 'read later'
        },
        {
          id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1',
          type: 'bookmark',
          createdAt: '2026-08-02T00:00:00.000Z',
          url: 'https://wiki.example.com/runbook',
          title: 'Runbook',
          domain: 'wiki.example.com'
        }
      ]
    }

    const markdown = renderMcpDetailExportMarkdown(pack)
    expect(markdown).toContain('# Yiveno detail export')
    expect(markdown).toContain('Exported: 2026-12-01T12:00:00.000Z')
    expect(markdown).toContain('## 1. Text excerpt')
    expect(markdown).toContain('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1')
    expect(markdown).toContain('[Deploy guide](https://docs.example.com/deploy)')
    expect(markdown).toContain('**Note:** read later')
    expect(markdown).toContain('> Ship the checklist first')
    expect(markdown).toContain('## 2. Bookmark')
    expect(markdown).toContain('**Title:** Runbook')
    expect(markdown).toContain('**URL:** https://wiki.example.com/runbook')
  })
})
