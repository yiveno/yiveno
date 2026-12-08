import { describe, expect, spyOn, test } from 'bun:test'

import * as memoryItems from '../../data-access/memory-items'
import type { MemoryItem } from '../../schemas/memory-item'
import type { Env } from '../../types/env'
import {
  recallCloudKeywordEvidence,
  renderMcpDetailExportMarkdown,
  tokenizeMcpClue,
  type McpCloudDetailExport
} from './cloud-keyword-recall'

const OWNER_ID = '11111111-1111-4111-8111-111111111111'
const PROFILE_ID = '22222222-2222-4222-8222-222222222222'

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

  test('无来源摘录：省略 Source 行，不出现 undefined', () => {
    const pack: McpCloudDetailExport = {
      version: 1,
      exportedAt: '2026-12-01T12:00:00.000Z',
      items: [
        {
          id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa9',
          type: 'text_excerpt',
          createdAt: '2026-08-01T00:00:00.000Z',
          selectedText: 'Manual note without source',
          pageTitle: 'Untitled'
        }
      ]
    }

    const markdown = renderMcpDetailExportMarkdown(pack)
    expect(markdown).toContain('## 1. Text excerpt')
    expect(markdown).toContain('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa9')
    expect(markdown).not.toContain('**Source:**')
    expect(markdown).not.toContain('undefined')
    expect(markdown).toContain('> Manual note without source')
  })
})

describe('recallCloudKeywordEvidence', () => {
  test('top-k 含无来源手动摘录 → 返回 pack 且该条无 sourceUrl/domain', async () => {
    const sourceless: MemoryItem = {
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa8',
      ownerId: OWNER_ID,
      sourceLocalProfileId: PROFILE_ID,
      type: 'text_excerpt',
      createdAt: '2026-08-01T00:00:00.000Z',
      updatedAt: '2026-08-05T00:00:00.000Z',
      clues: {
        keywords: ['manual', 'excerpt'],
        tags: ['note'],
        entities: [],
        summary: 'A manual excerpt',
        openCount: 0,
        settledCount: 0,
        dismissCount: 0
      },
      payload: {
        selectedText: 'Manual excerpt without source',
        pageTitle: 'Untitled note'
      }
    }

    const spy = spyOn(memoryItems, 'pullMemoryItems').mockResolvedValue([sourceless])
    try {
      const pack = await recallCloudKeywordEvidence({} as Env, OWNER_ID, 'manual excerpt', 3)
      expect(pack).not.toBeNull()
      expect(pack!.items).toHaveLength(1)
      const item = pack!.items[0]!
      expect(item.type).toBe('text_excerpt')
      if (item.type === 'text_excerpt') {
        expect(item.sourceUrl).toBeUndefined()
        expect(item.domain).toBeUndefined()
        expect(item.selectedText).toBe('Manual excerpt without source')
        expect(item.pageTitle).toBe('Untitled note')
      }
    } finally {
      spy.mockRestore()
    }
  })
})
