/**
 * 零行为变更：现行拼接字段/截断/总长与改前逐字一致。
 */
import { describe, expect, it } from 'vitest'

import { buildEmbeddingTextFromMemoryItem } from '@/core/memory/build-embedding-text'
import {
  createBookmarkMemoryItem,
  createTextExcerptMemoryItem
} from '@/core/memory/create-memory-item'

describe('buildEmbeddingTextFromMemoryItem · 零行为变更回归', () => {
  it('embedding text unchanged：摘录 title+excerpt+note+keywords 截断与总长', () => {
    const title = 'T'.repeat(250)
    const excerpt = 'E'.repeat(900)
    const note = 'N'.repeat(450)
    const keywords = Array.from({ length: 40 }, (_, i) => `kw${i}`).join(' ')
    const item = createTextExcerptMemoryItem({
      ownerId: 'o',
      sourceLocalProfileId: 'p',
      payload: {
        selectedText: excerpt,
        pageTitle: 'page',
        sourceUrl: 'https://example.com/x'
      },
      clues: {
        title,
        note,
        keywords: keywords.split(' '),
        // tags/entities/domain 不得进入拼接
        tags: ['must-not-appear-in-embed-text'],
        entities: ['entity-must-not-appear'],
        summary: 'summary-for-bookmark-path-only'
      }
    })

    const text = buildEmbeddingTextFromMemoryItem(item)
    expect(text).not.toContain('must-not-appear-in-embed-text')
    expect(text).not.toContain('entity-must-not-appear')
    // title 200 + excerpt 800 + note 400 + keywords 200，总长 ≤2000
    expect(text.length).toBeLessThanOrEqual(2000)
    expect(text.startsWith('T'.repeat(200))).toBe(true)
    expect(text).toContain('E'.repeat(800))
    expect(text).toContain('N'.repeat(400))
  })

  it('embedding text unchanged：书签用 clues.summary 作摘录段', () => {
    const item = createBookmarkMemoryItem({
      ownerId: 'o',
      sourceLocalProfileId: 'p',
      payload: { title: 'Bookmark Title', url: 'https://example.com/b' },
      clues: {
        title: 'Bookmark Title',
        summary: 'Bookmark summary body for embed',
        note: 'bookmark note',
        keywords: ['alpha', 'beta']
      }
    })
    const text = buildEmbeddingTextFromMemoryItem(item)
    expect(text).toBe(
      ['Bookmark Title', 'Bookmark summary body for embed', 'bookmark note', 'alpha beta'].join(
        '\n'
      )
    )
  })
})
