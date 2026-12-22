import { describe, expect, it } from 'vitest'

import {
  createBookmarkMemoryItem,
  createTextExcerptMemoryItem
} from '@/core/memory/create-memory-item'
import {
  ENRICHMENT_REUSE_MIN_EXCERPT_CHARS,
  canonicalizeBookmarkDuplicateUrl,
  getEmbedReuseKey,
  getEnrichmentReuseKey,
  getMemoryFoldKey,
  isEligibleForEnrichmentReuse,
  serializeMemoryFoldKey
} from '@/core/memory/derive-memory-duplicate-key'

describe('derive-memory-duplicate-key', () => {
  it('书签：规范化完整 URL 作折叠 / enrichment / embed 键', () => {
    expect(canonicalizeBookmarkDuplicateUrl('https://www.Example.com/path/')).toBe(
      'https://example.com/path'
    )

    const item = createBookmarkMemoryItem({
      ownerId: 'o',
      sourceLocalProfileId: 'p',
      payload: { title: 'A', url: 'https://www.ai-bot.cn/' }
    })
    const key = serializeMemoryFoldKey(getMemoryFoldKey(item))
    expect(key).toBe('b:https://ai-bot.cn/')
    expect(getEnrichmentReuseKey(item)).toBe('enrich:b:https://ai-bot.cn/')
    // embed 键含 URL + 文本指纹；同 URL 无 title/tags/summary/note 时指纹为空
    expect(getEmbedReuseKey(item)).toMatch(/^embed:b:https:\/\/ai-bot\.cn\//)
  })

  it('摘录：折叠与 enrichment 仅正文；embed 含 pageTitle + note', () => {
    const longText = 'x'.repeat(ENRICHMENT_REUSE_MIN_EXCERPT_CHARS)
    const a = createTextExcerptMemoryItem({
      ownerId: 'o',
      sourceLocalProfileId: 'p',
      payload: {
        selectedText: longText,
        pageTitle: 'Page A',
        sourceUrl: 'https://a.example/1',
        domain: 'a.example'
      }
    })
    const b = createTextExcerptMemoryItem({
      ownerId: 'o',
      sourceLocalProfileId: 'p',
      payload: {
        selectedText: longText,
        pageTitle: 'Page B',
        sourceUrl: 'https://b.example/2',
        domain: 'b.example'
      }
    })

    expect(serializeMemoryFoldKey(getMemoryFoldKey(a))).toBe(
      serializeMemoryFoldKey(getMemoryFoldKey(b))
    )
    expect(getEnrichmentReuseKey(a)).toBe(getEnrichmentReuseKey(b))
    expect(getEmbedReuseKey(a)).not.toBe(getEmbedReuseKey(b))
  })

  it('does not reuse bookmark donor embedding when title, tags, summary, or note differ for same URL', () => {
    const base = {
      ownerId: 'o',
      sourceLocalProfileId: 'p',
      payload: { title: 'Same Title', url: 'https://www.Example.com/path/' }
    } as const
    const a = createBookmarkMemoryItem({
      ...base,
      clues: { title: 'Same Title', tags: ['a'], summary: 's1', note: 'n1' }
    })
    const bTitle = createBookmarkMemoryItem({
      ...base,
      payload: { ...base.payload, title: 'Other Title' },
      clues: { title: 'Other Title', tags: ['a'], summary: 's1', note: 'n1' }
    })
    const bTags = createBookmarkMemoryItem({
      ...base,
      clues: { title: 'Same Title', tags: ['b'], summary: 's1', note: 'n1' }
    })
    const bSummary = createBookmarkMemoryItem({
      ...base,
      clues: { title: 'Same Title', tags: ['a'], summary: 's2', note: 'n1' }
    })
    const bNote = createBookmarkMemoryItem({
      ...base,
      clues: { title: 'Same Title', tags: ['a'], summary: 's1', note: 'n2' }
    })
    const sameText = createBookmarkMemoryItem({
      ...base,
      clues: { title: 'Same Title', tags: ['a'], summary: 's1', note: 'n1' }
    })

    expect(getEmbedReuseKey(a)).not.toBe(getEmbedReuseKey(bTitle))
    expect(getEmbedReuseKey(a)).not.toBe(getEmbedReuseKey(bTags))
    expect(getEmbedReuseKey(a)).not.toBe(getEmbedReuseKey(bSummary))
    expect(getEmbedReuseKey(a)).not.toBe(getEmbedReuseKey(bNote))
    expect(getEmbedReuseKey(a)).toBe(getEmbedReuseKey(sameText))
  })

  it('摘录 enrichment：过短或有 note 时不复用', () => {
    const short = createTextExcerptMemoryItem({
      ownerId: 'o',
      sourceLocalProfileId: 'p',
      payload: {
        selectedText: 'too short',
        pageTitle: 'P',
        sourceUrl: 'https://a.example',
        domain: 'a.example'
      }
    })
    expect(isEligibleForEnrichmentReuse(short)).toBe(false)
    expect(getEnrichmentReuseKey(short)).toBeNull()

    const withNote = createTextExcerptMemoryItem({
      ownerId: 'o',
      sourceLocalProfileId: 'p',
      payload: {
        selectedText: 'x'.repeat(ENRICHMENT_REUSE_MIN_EXCERPT_CHARS),
        pageTitle: 'P',
        sourceUrl: 'https://a.example',
        domain: 'a.example'
      },
      clues: { note: 'my note' }
    })
    expect(getEnrichmentReuseKey(withNote)).toBeNull()
  })
})
