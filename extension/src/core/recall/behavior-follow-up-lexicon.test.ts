import { describe, expect, it } from 'vitest'

import { isExplicitBehaviorFollowUpClue } from '@/core/recall/behavior-follow-up-lexicon'

describe('isExplicitBehaviorFollowUpClue', () => {
  it('显式跟进闭集命中', () => {
    for (const clue of ['换一个', '下一批', '再来几个', '下一个', 'next', 'more', 'show more']) {
      expect(isExplicitBehaviorFollowUpClue(clue), clue).toBe(true)
    }
  })

  it('破坏性 / 创作 instruction 不命中', () => {
    for (const clue of ['把书签全删了', '导出全部', '写首诗', 'delete all bookmarks']) {
      expect(isExplicitBehaviorFollowUpClue(clue), clue).toBe(false)
    }
  })
})
