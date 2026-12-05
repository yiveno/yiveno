import { beforeEach, describe, expect, it, vi } from 'vitest'

import type { MemoryItem } from '@/core/memory/memory-item'
import {
  buildExcerptVaultListRows,
  collectBookmarkExportableMemoryIds
} from '@/pages/vault/vault-excerpt-list-rows'

describe('vault-excerpt-list-rows', () => {
  beforeEach(() => {
    vi.stubGlobal('chrome', {
      runtime: {
        getURL: (path: string) => `chrome-extension://test/${path}`
      },
      i18n: {
        getMessage: (key: string) => key,
        getUILanguage: () => 'en-US'
      }
    })
  })

  it('预计算 savedAtLabel 与 pageTitle', () => {
    const item = {
      id: 'm1',
      type: 'text_excerpt',
      payload: {
        sourceUrl: 'https://example.com',
        selectedText: 'hello',
        pageTitle: 'Example',
        domain: 'example.com'
      },
      clues: { note: 'n' },
      createdAt: '2026-01-15T10:00:00.000Z',
      updatedAt: '2026-01-16T10:00:00.000Z'
    } as MemoryItem

    const rows = buildExcerptVaultListRows([item])
    expect(rows[0]?.savedAtLabel).toBeTruthy()
    expect(rows[0]?.note).toBe('n')
    expect(rows[0]?.kind).toBe('text_excerpt')
    expect(rows[0]?.updatedAt).toBe('2026-01-16T10:00:00.000Z')
    expect(rows[0]?.domain).toBe('example.com')
    expect(rows[0]?.pageTitle).toBe('Example')
  })

  it('收集书签 export id', () => {
    const ids = collectBookmarkExportableMemoryIds([
      { kind: 'folder' },
      { kind: 'bookmark', memoryItemId: 'a' },
      { kind: 'bookmark' }
    ])
    expect(ids).toEqual(['a'])
  })

  it('手动无来源：无 sourceUrl/domain；有 sourceLabel 写入行', () => {
    const bare = {
      id: 'm2',
      type: 'text_excerpt',
      payload: {
        selectedText: 'hand text',
        pageTitle: ''
      },
      clues: {},
      createdAt: '2026-01-15T10:00:00.000Z',
      updatedAt: '2026-01-15T10:00:00.000Z'
    } as MemoryItem
    const labeled = {
      id: 'm3',
      type: 'text_excerpt',
      payload: {
        selectedText: 'hand text',
        pageTitle: '',
        sourceLabel: 'meeting notes'
      },
      clues: {},
      createdAt: '2026-01-15T10:00:00.000Z',
      updatedAt: '2026-01-15T10:00:00.000Z'
    } as MemoryItem

    const [bareRow, labeledRow] = buildExcerptVaultListRows([bare, labeled])
    expect(bareRow?.sourceUrl).toBeUndefined()
    expect(bareRow?.domain).toBeUndefined()
    expect(bareRow?.sourceLabel).toBeUndefined()
    expect(labeledRow?.sourceLabel).toBe('meeting notes')
    expect(labeledRow?.sourceUrl).toBeUndefined()
  })
})
