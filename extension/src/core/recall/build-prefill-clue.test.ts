import { describe, expect, it } from 'vitest'

import { buildRecallPrefillClue, RECALL_PREFILL_CLUE_MAX } from '@/core/recall/build-prefill-clue'

describe('build-prefill-clue', () => {
  it('buildRecallPrefillClue 压缩空白并按业务上限截断', () => {
    expect(buildRecallPrefillClue('  a   b  ')).toBe('a b')
    expect(buildRecallPrefillClue('')).toBeNull()
    expect(buildRecallPrefillClue('   ')).toBeNull()
    const long = '字'.repeat(RECALL_PREFILL_CLUE_MAX + 5)
    const clue = buildRecallPrefillClue(long)
    expect(clue?.endsWith('…')).toBe(true)
    expect(clue?.length).toBe(RECALL_PREFILL_CLUE_MAX)
  })
})
