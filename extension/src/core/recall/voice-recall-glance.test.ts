import { describe, expect, it } from 'vitest'

import {
  createBookmarkMemoryItem,
  createTextExcerptMemoryItem
} from '@/core/memory/create-memory-item'
import {
  VOICE_RECALL_NOTIFICATION_TITLE_MAX,
  buildVoiceRecallHandoffNotificationTitle,
  resolveVoiceRecallCandidateTitle,
  resolveVoiceRecallGlanceCandidate,
  truncateVoiceRecallNotificationTitle
} from '@/core/recall/voice-recall-glance'
import type { RecallMatch, RecallResult } from '@/core/recall/recall-result'

const OWNER = '11111111-1111-4111-8111-111111111111'
const PROFILE = '22222222-2222-4222-8222-222222222222'

function bookmarkMatch(title: string, url: string, score: number): RecallMatch {
  const item = createBookmarkMemoryItem({
    ownerId: OWNER,
    sourceLocalProfileId: PROFILE,
    payload: { title, url },
    clues: {}
  })
  return { item, score, matchedFields: ['title'] }
}

describe('voice-recall-glance', () => {
  it('truncateVoiceRecallNotificationTitle：短标题原样；超长截断加省略', () => {
    expect(truncateVoiceRecallNotificationTitle('Retention')).toBe('Retention')
    const long = 'A'.repeat(VOICE_RECALL_NOTIFICATION_TITLE_MAX + 20)
    const out = truncateVoiceRecallNotificationTitle(long)
    expect(out.length).toBe(VOICE_RECALL_NOTIFICATION_TITLE_MAX)
    expect(out.endsWith('…')).toBe(true)
    expect(out.slice(0, -1)).toBe('A'.repeat(VOICE_RECALL_NOTIFICATION_TITLE_MAX - 1))
  })

  it('resolveVoiceRecallGlanceCandidate：优先 topPick，否则 alsoPossible[0]', () => {
    const top = bookmarkMatch('Top', 'https://top.example', 50)
    const also = bookmarkMatch('Also', 'https://also.example', 40)
    const withTop: RecallResult = {
      outcome: 'top_pick',
      topPick: top,
      alsoPossible: [also],
      totalRankedCount: 2,
      clue: 'x'
    }
    expect(resolveVoiceRecallGlanceCandidate(withTop)).toBe(top)

    const onlyAlso: RecallResult = {
      outcome: 'need_a_clue',
      topPick: null,
      alsoPossible: [also],
      totalRankedCount: 1,
      clue: 'x'
    }
    expect(resolveVoiceRecallGlanceCandidate(onlyAlso)).toBe(also)

    const empty: RecallResult = {
      outcome: 'no_match',
      topPick: null,
      alsoPossible: [],
      totalRankedCount: 0,
      clue: 'x'
    }
    expect(resolveVoiceRecallGlanceCandidate(empty)).toBeNull()
  })

  it('resolveVoiceRecallCandidateTitle：书签 title；摘录正式标题', () => {
    const bm = bookmarkMatch('Retention notes', 'https://example.com/r', 40)
    expect(resolveVoiceRecallCandidateTitle(bm)).toBe('Retention notes')

    const excerpt = createTextExcerptMemoryItem({
      ownerId: OWNER,
      sourceLocalProfileId: PROFILE,
      payload: {
        selectedText: 'body text here',
        pageTitle: 'Page Name',
        sourceUrl: 'https://example.com/page'
      },
      clues: { title: 'Formal excerpt title', titleSource: 'user' }
    })
    expect(
      resolveVoiceRecallCandidateTitle({
        item: excerpt,
        score: 12,
        matchedFields: ['title']
      })
    ).toBe('Formal excerpt title')
  })

  it('buildVoiceRecallHandoffNotificationTitle：有候选用截断标题，否则 fallback', () => {
    const longTitle = 'Z'.repeat(VOICE_RECALL_NOTIFICATION_TITLE_MAX + 10)
    const result: RecallResult = {
      outcome: 'need_a_clue',
      topPick: bookmarkMatch(longTitle, 'https://z.example', 30),
      alsoPossible: [],
      totalRankedCount: 1,
      clue: 'z'
    }
    const title = buildVoiceRecallHandoffNotificationTitle(result, 'Yiveno')
    expect(title.length).toBe(VOICE_RECALL_NOTIFICATION_TITLE_MAX)
    expect(title.endsWith('…')).toBe(true)

    const empty: RecallResult = {
      outcome: 'no_match',
      topPick: null,
      alsoPossible: [],
      totalRankedCount: 0,
      clue: 'z'
    }
    expect(buildVoiceRecallHandoffNotificationTitle(empty, 'Yiveno')).toBe('Yiveno')
  })
})
