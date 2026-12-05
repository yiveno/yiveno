import { describe, expect, it } from 'vitest'

import type { MemoryItem } from '@/core/memory/memory-item'
import {
  buildDetailExport,
  parseDetailExport,
  renderDetailExportMarkdown,
  validateDetailExportSelectionCount
} from '@/core/recall/detail-export'

const excerpt: MemoryItem = {
  id: '00000000-0000-4000-8000-000000000001',
  type: 'text_excerpt',
  createdAt: '2026-08-27T12:00:00.000Z',
  updatedAt: '2026-08-27T12:00:00.000Z',
  payload: {
    sourceUrl: 'https://example.com/a',
    selectedText: 'Hello world',
    pageTitle: 'Example',
    domain: 'example.com'
  },
  clues: {
    keywords: [],
    entities: [],
    tags: [],
    openCount: 0,
    settledCount: 0,
    dismissCount: 0
  },
  ownerId: '00000000-0000-4000-8000-000000000099',
  sourceLocalProfileId: '00000000-0000-4000-8000-000000000098'
}

describe('detail-export', () => {
  it('validateDetailExportSelectionCount 至少 1 条', () => {
    expect(validateDetailExportSelectionCount(0)).toBe(false)
    expect(validateDetailExportSelectionCount(1)).toBe(true)
    expect(validateDetailExportSelectionCount(12)).toBe(true)
  })

  it('buildDetailExport 含摘录字段', () => {
    const pack = buildDetailExport([excerpt], '2026-08-27T12:00:00.000Z')
    expect(pack.items).toHaveLength(1)
    expect(pack.items[0]?.type).toBe('text_excerpt')
    expect(() => parseDetailExport(pack)).not.toThrow()
  })

  it('renderDetailExportMarkdown 标题为 detail export', () => {
    const pack = buildDetailExport([excerpt, excerpt], '2026-08-27T12:00:00.000Z')
    const md = renderDetailExportMarkdown(pack)
    expect(md.startsWith('# Yiveno detail export')).toBe(true)
  })

  it('无来源摘录：不输出 Source/Domain 行；有 sourceLabel 输出纯文本 Source', () => {
    const manual: MemoryItem = {
      ...excerpt,
      id: '00000000-0000-4000-8000-000000000002',
      payload: {
        selectedText: 'Hand typed',
        pageTitle: '',
        sourceLabel: 'meeting notes'
      }
    }
    const pack = buildDetailExport([manual], '2026-08-27T12:00:00.000Z')
    const md = renderDetailExportMarkdown(pack)
    expect(md).toContain('- **Source:** meeting notes')
    expect(md).not.toContain('**Domain:**')
    expect(md).not.toContain('](http')

    const bare: MemoryItem = {
      ...excerpt,
      id: '00000000-0000-4000-8000-000000000003',
      payload: {
        selectedText: 'No provenance',
        pageTitle: ''
      }
    }
    const bareMd = renderDetailExportMarkdown(buildDetailExport([bare], '2026-08-27T12:00:00.000Z'))
    expect(bareMd).not.toContain('**Source:**')
    expect(bareMd).not.toContain('**Domain:**')
  })
})
