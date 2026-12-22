import { beforeEach, describe, expect, it, vi } from 'vitest'

import type { RecallResult } from '@/core/recall/recall-result'

const sessionGet = vi.fn()
const sessionSet = vi.fn()
const sessionRemove = vi.fn()

vi.stubGlobal('chrome', {
  storage: {
    session: {
      get: (...args: unknown[]) => sessionGet(...args),
      set: (...args: unknown[]) => sessionSet(...args),
      remove: (...args: unknown[]) => sessionRemove(...args)
    }
  }
})

describe('voice-recall-handoff-storage', () => {
  beforeEach(() => {
    sessionGet.mockReset()
    sessionSet.mockReset()
    sessionRemove.mockReset()
    sessionSet.mockResolvedValue(undefined)
    sessionRemove.mockResolvedValue(undefined)
  })

  it('consume：show_result 保留 restoreComposerClue；restore_clue 保留原文', async () => {
    const emptyResult: RecallResult = {
      outcome: 'no_match',
      topPick: null,
      alsoPossible: [],
      totalRankedCount: 0,
      clue: 'zzzz'
    }
    sessionGet
      .mockResolvedValueOnce({
        'yiveno.voiceRecallHandoff': {
          kind: 'show_result',
          clue: 'zzzz',
          result: emptyResult,
          restoreComposerClue: true
        }
      })
      .mockResolvedValueOnce({
        'yiveno.voiceRecallHandoff': {
          kind: 'restore_clue',
          clue: '  keep me  '
        }
      })

    const { consumeVoiceRecallHandoff } =
      await import('@/infrastructure/storage/voice-recall-handoff-storage')

    await expect(consumeVoiceRecallHandoff()).resolves.toEqual({
      kind: 'show_result',
      clue: 'zzzz',
      result: emptyResult,
      restoreComposerClue: true
    })
    await expect(consumeVoiceRecallHandoff()).resolves.toEqual({
      kind: 'restore_clue',
      clue: 'keep me'
    })
  })

  it('writeVoiceRecallHandoff：restore_clue 写入 session', async () => {
    const { writeVoiceRecallHandoff } =
      await import('@/infrastructure/storage/voice-recall-handoff-storage')
    await writeVoiceRecallHandoff({ kind: 'restore_clue', clue: 'retry this' })
    expect(sessionSet).toHaveBeenCalledWith({
      'yiveno.voiceRecallHandoff': { kind: 'restore_clue', clue: 'retry this' }
    })
  })
})
