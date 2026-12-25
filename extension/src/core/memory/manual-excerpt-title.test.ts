import { describe, expect, it } from 'vitest'

import {
  createBookmarkMemoryItem,
  createTextExcerptMemoryItem
} from '@/core/memory/create-memory-item'
import {
  isFormalExcerptTitleSource,
  isManualExcerptTitlePending,
  isManualTextExcerpt,
  shouldWantEnrichmentTitle
} from '@/core/memory/manual-excerpt-title'

const owner = {
  ownerId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  sourceLocalProfileId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
}

describe('manual-excerpt-title', () => {
  it('手动与划词待生成参与 wantTitle；书签不参与', () => {
    const manual = createTextExcerptMemoryItem({
      ...owner,
      payload: { selectedText: 'enough body text here', pageTitle: '' },
      clues: { title: 'derived line', titleSource: 'derived' },
      captureEntry: 'manual'
    })
    const selection = createTextExcerptMemoryItem({
      ...owner,
      payload: {
        selectedText: 'selection body text long enough',
        pageTitle: 'Page',
        sourceUrl: 'https://example.com/a'
      },
      captureEntry: 'selection_toolbar'
    })
    const bookmark = createBookmarkMemoryItem({
      ...owner,
      payload: { title: 'Book', url: 'https://example.com/b' }
    })

    expect(isManualTextExcerpt(manual)).toBe(true)
    expect(isManualExcerptTitlePending(manual)).toBe(true)
    expect(shouldWantEnrichmentTitle(manual)).toBe(true)

    expect(isManualExcerptTitlePending(selection)).toBe(false)
    expect(shouldWantEnrichmentTitle(selection)).toBe(true)
    expect(shouldWantEnrichmentTitle(selection, { selectionAutoTitleEnabled: false })).toBe(false)
    expect(isManualExcerptTitlePending(bookmark)).toBe(false)
  })

  it('isFormalExcerptTitleSource：仅 llm/user 为正式标题', () => {
    expect(isFormalExcerptTitleSource('llm')).toBe(true)
    expect(isFormalExcerptTitleSource('user')).toBe(true)
    expect(isFormalExcerptTitleSource('derived')).toBe(false)
    expect(isFormalExcerptTitleSource(undefined)).toBe(false)
  })

  it('titleSource=user / llm 不再待生成；derived 与缺省待生成', () => {
    const userLocked = createTextExcerptMemoryItem({
      ...owner,
      payload: { selectedText: 'body text long enough', pageTitle: '' },
      clues: { title: 'My title', titleSource: 'user' },
      captureEntry: 'manual'
    })
    const llmDone = createTextExcerptMemoryItem({
      ...owner,
      payload: { selectedText: 'body text long enough', pageTitle: '' },
      clues: { title: 'LLM title', titleSource: 'llm' },
      captureEntry: 'manual'
    })
    const legacy = createTextExcerptMemoryItem({
      ...owner,
      payload: { selectedText: 'body text long enough', pageTitle: '' },
      clues: { title: 'first line' },
      captureEntry: 'manual'
    })

    expect(isManualExcerptTitlePending(userLocked)).toBe(false)
    expect(isManualExcerptTitlePending(llmDone)).toBe(false)
    expect(isManualExcerptTitlePending(legacy)).toBe(true)
    expect(isFormalExcerptTitleSource('user')).toBe(true)
    expect(isFormalExcerptTitleSource('llm')).toBe(true)
    expect(isFormalExcerptTitleSource('derived')).toBe(false)
    expect(isFormalExcerptTitleSource(undefined)).toBe(false)
  })
})
