import { describe, expect, it } from 'vitest'

import {
  createBookmarkMemoryItem,
  createTextExcerptMemoryItem
} from '@/core/memory/create-memory-item'
import {
  parseOmniboxLocalKeywordClue,
  rankMemoryItemsForOmniboxLocalKeyword
} from '@/core/recall/omnibox-local-keyword-rank'

const baseContext = {
  ownerId: '11111111-1111-4111-8111-111111111111',
  sourceLocalProfileId: '22222222-2222-4222-8222-222222222222',
  now: () => '2026-07-22T06:00:00.000Z'
}

describe('omnibox-local-keyword-rank', () => {
  it('按分数降序；同一 clue 可同时命中摘录与书签', () => {
    const excerpt = createTextExcerptMemoryItem({
      ...baseContext,
      payload: {
        selectedText: 'retention analysis notes',
        sourceUrl: 'https://example.com/retention',
        pageTitle: 'Notes'
      }
    })
    const bookmark = createBookmarkMemoryItem({
      ...baseContext,
      payload: {
        title: 'Retention playbook',
        url: 'https://docs.example.com/retention'
      }
    })
    const noise = createBookmarkMemoryItem({
      ...baseContext,
      payload: {
        title: 'Unrelated gardening tips',
        url: 'https://example.com/garden'
      }
    })

    const ranked = rankMemoryItemsForOmniboxLocalKeyword([noise, excerpt, bookmark], 'retention')
    expect(ranked.length).toBeGreaterThanOrEqual(2)
    expect(ranked.map(m => m.item.id)).toEqual(expect.arrayContaining([excerpt.id, bookmark.id]))
    expect(ranked.map(m => m.item.id)).not.toContain(noise.id)
    for (let i = 1; i < ranked.length; i += 1) {
      expect(ranked[i - 1]!.score).toBeGreaterThanOrEqual(ranked[i]!.score)
    }
  })

  it('parseOmniboxLocalKeywordClue 为规则 parse（同步、无 LLM）', () => {
    const parsed = parseOmniboxLocalKeywordClue('bookmark about retention')
    expect(parsed).toBeTruthy()
    expect(typeof parsed.contentTerms).toBe('object')
  })
})
