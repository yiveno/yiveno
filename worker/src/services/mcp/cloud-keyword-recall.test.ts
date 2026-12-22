import { describe, expect, spyOn, test } from 'bun:test'

import * as memoryItems from '../../data-access/memory-items'
import type { MemoryItem } from '../../schemas/memory-item'
import type { Env } from '../../types/env'
import {
  meetsMcpHitThreshold,
  recallCloudKeywordEvidence,
  renderMcpDetailExportMarkdown,
  scoreMcpItem,
  tokenizeMcpClue,
  type McpCloudDetailExport
} from './cloud-keyword-recall'

const OWNER_ID = '11111111-1111-4111-8111-111111111111'
const PROFILE_ID = '22222222-2222-4222-8222-222222222222'

describe('tokenizeMcpClue', () => {
  test('拆出小写 token 并去重', () => {
    expect(tokenizeMcpClue('Deploy Checklist deploy')).toEqual(['deploy', 'checklist'])
  })

  test('忽略过短片段与停用词', () => {
    expect(tokenizeMcpClue('a to i')).toEqual([])
    expect(tokenizeMcpClue('the about stuff')).toEqual([])
  })

  test('标点与连字符当作分隔', () => {
    expect(tokenizeMcpClue('foo-bar, baz!')).toEqual(['foo', 'bar', 'baz'])
  })

  test('纯中文线索保留主题 token（过滤「关于/东西」等停用）', () => {
    const tokens = tokenizeMcpClue('部署清单')
    expect(tokens).toContain('部署清单')
    expect(tokens.some(t => t.includes('部署'))).toBe(true)

    const wrapped = tokenizeMcpClue('找那篇关于部署的文章')
    expect(wrapped.some(t => t.includes('部署'))).toBe(true)
    expect(wrapped).not.toContain('关于')
    expect(wrapped).not.toContain('东西')
  })
})

describe('meetsMcpHitThreshold / scoreMcpItem', () => {
  const base: MemoryItem = {
    id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1',
    ownerId: OWNER_ID,
    sourceLocalProfileId: PROFILE_ID,
    type: 'text_excerpt',
    createdAt: '2026-08-01T00:00:00.000Z',
    updatedAt: '2026-08-05T00:00:00.000Z',
    clues: {
      keywords: ['deploy'],
      tags: [],
      entities: [],
      summary: '',
      openCount: 0,
      settledCount: 0,
      dismissCount: 0,
      title: 'Deploy guide'
    },
    payload: {
      selectedText: 'Unrelated body mentioning checklist once',
      pageTitle: 'Deploy guide'
    }
  }

  test('拉丁单 token 须强证据（标题/keywords）', () => {
    const strong = scoreMcpItem(base, ['deploy'])
    expect(meetsMcpHitThreshold(strong, 1)).toBe(true)

    const weakOnly: MemoryItem = {
      ...base,
      clues: { ...base.clues, keywords: [], title: 'Other' },
      payload: { selectedText: 'random deploy noise in body', pageTitle: 'Other' }
    }
    const weak = scoreMcpItem(weakOnly, ['deploy'])
    // 正文命中但无强字段 → 单 token 不交付
    expect(weak.hitCount).toBeGreaterThan(0)
    expect(meetsMcpHitThreshold(weak, 1)).toBe(false)
  })

  test('中文主题 token 可命中', () => {
    const zh: MemoryItem = {
      ...base,
      clues: { ...base.clues, keywords: ['部署'], title: '部署清单' },
      payload: { selectedText: '部署清单第一步', pageTitle: '部署清单' }
    }
    const tokens = tokenizeMcpClue('部署清单')
    const scored = scoreMcpItem(zh, tokens)
    expect(meetsMcpHitThreshold(scored, tokens.length)).toBe(true)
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
        dismissCount: 0,
        title: 'Untitled note'
      },
      payload: {
        selectedText: 'Manual excerpt without source',
        pageTitle: 'Untitled note'
      }
    }

    const spy = spyOn(memoryItems, 'pullMemoryItems').mockResolvedValue({
      items: [sourceless],
      droppedCount: 0
    })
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

  test('纯中文线索命中中文标题 → 返回 pack（不再 404）', async () => {
    const zhRow: MemoryItem = {
      id: 'dddddddd-dddd-4ddd-8ddd-ddddddddddd1',
      ownerId: OWNER_ID,
      sourceLocalProfileId: PROFILE_ID,
      type: 'text_excerpt',
      createdAt: '2026-08-01T00:00:00.000Z',
      updatedAt: '2026-08-05T00:00:00.000Z',
      clues: {
        keywords: ['部署'],
        tags: [],
        entities: [],
        summary: '',
        openCount: 0,
        settledCount: 0,
        dismissCount: 0,
        title: '部署清单'
      },
      payload: {
        selectedText: '部署清单第一步',
        pageTitle: '部署清单'
      }
    }
    const spy = spyOn(memoryItems, 'pullMemoryItems').mockResolvedValue({
      items: [zhRow],
      droppedCount: 0
    })
    try {
      const pack = await recallCloudKeywordEvidence({} as Env, OWNER_ID, '部署清单', 3)
      expect(pack).not.toBeNull()
      expect(pack!.items[0]?.id).toBe('dddddddd-dddd-4ddd-8ddd-ddddddddddd1')
    } finally {
      spy.mockRestore()
    }
  })
})
