import { describe, expect, it } from 'vitest'

import {
  isUiScopedMessage,
  parseChromeBookmarkTreeChangedMessage,
  parseExcerptCaptureSucceededMessage,
  parseRecallSaneFusionUpdateMessage,
  parseRecallVisibleProgressMessage,
  UI_MESSAGE_SCOPE
} from '@/core/messaging/ui-messages'

describe('ui-messages', () => {
  it('解析 CHROME_BOOKMARK_TREE_CHANGED', () => {
    expect(
      parseChromeBookmarkTreeChangedMessage({
        scope: UI_MESSAGE_SCOPE,
        type: 'CHROME_BOOKMARK_TREE_CHANGED'
      })
    ).toEqual({ scope: 'ui', type: 'CHROME_BOOKMARK_TREE_CHANGED' })
  })

  it('解析 RECALL_VISIBLE_PROGRESS', () => {
    expect(
      parseRecallVisibleProgressMessage({
        scope: UI_MESSAGE_SCOPE,
        type: 'RECALL_VISIBLE_PROGRESS',
        payload: { progressRequestId: 'req-1', stage: 'narrowing' }
      })
    ).toEqual({
      scope: 'ui',
      type: 'RECALL_VISIBLE_PROGRESS',
      payload: { progressRequestId: 'req-1', stage: 'narrowing' }
    })
  })

  it('解析 RECALL_SANE_FUSION_UPDATE', () => {
    const result = {
      outcome: 'top_pick',
      topPick: null,
      alsoPossible: [],
      totalRankedCount: 0,
      clue: 'x'
    }
    expect(
      parseRecallSaneFusionUpdateMessage({
        scope: UI_MESSAGE_SCOPE,
        type: 'RECALL_SANE_FUSION_UPDATE',
        payload: { progressRequestId: 'req-sane', result }
      })
    ).toEqual({
      scope: 'ui',
      type: 'RECALL_SANE_FUSION_UPDATE',
      payload: { progressRequestId: 'req-sane', result }
    })
    expect(
      parseRecallSaneFusionUpdateMessage({
        scope: UI_MESSAGE_SCOPE,
        type: 'RECALL_SANE_FUSION_UPDATE',
        payload: { progressRequestId: 'req', result: { outcome: 'bogus', alsoPossible: [] } }
      })
    ).toBeNull()
  })

  it('解析 EXCERPT_CAPTURE_SUCCEEDED', () => {
    expect(
      parseExcerptCaptureSucceededMessage({
        scope: UI_MESSAGE_SCOPE,
        type: 'EXCERPT_CAPTURE_SUCCEEDED'
      })
    ).toEqual({ scope: 'ui', type: 'EXCERPT_CAPTURE_SUCCEEDED' })
    expect(
      parseExcerptCaptureSucceededMessage({
        scope: 'background',
        type: 'EXCERPT_CAPTURE_SUCCEEDED'
      })
    ).toBeNull()
  })

  it('拒绝 background scope 与未知 type', () => {
    expect(
      parseChromeBookmarkTreeChangedMessage({
        scope: 'background',
        type: 'CHROME_BOOKMARK_TREE_CHANGED'
      })
    ).toBeNull()
    expect(
      parseChromeBookmarkTreeChangedMessage({
        scope: UI_MESSAGE_SCOPE,
        type: 'UNKNOWN'
      })
    ).toBeNull()
    expect(
      parseRecallVisibleProgressMessage({
        scope: UI_MESSAGE_SCOPE,
        type: 'RECALL_VISIBLE_PROGRESS',
        payload: { progressRequestId: 'x', stage: 'thinking' }
      })
    ).toBeNull()
    expect(isUiScopedMessage({ scope: 'ui', type: 'x' })).toBe(true)
    expect(isUiScopedMessage({ scope: 'background', type: 'x' })).toBe(false)
  })
})
