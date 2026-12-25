/**
 * P1-15②：handoff 会话/窗口归属；非本窗丢弃不串台；New find 世代作废在途 apply。
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { nextTick, ref } from 'vue'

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
  },
  windows: {
    getCurrent: vi.fn().mockResolvedValue({ id: 7 })
  }
})

vi.mock('@/infrastructure/logging/logger', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() }
}))

const emptyResult: RecallResult = {
  outcome: 'no_match',
  topPick: null,
  alsoPossible: [],
  totalRankedCount: 0,
  clue: 'x'
}

describe('voice-recall-handoff 归属校验', () => {
  beforeEach(() => {
    sessionGet.mockReset()
    sessionSet.mockReset()
    sessionRemove.mockReset()
    sessionSet.mockResolvedValue(undefined)
    sessionRemove.mockResolvedValue(undefined)
    vi.resetModules()
  })

  it('consume：窗口不匹配 → 不 remove、返回 null（留给本窗）', async () => {
    sessionGet.mockResolvedValue({
      'yiveno.voiceRecallHandoff': {
        kind: 'show_result',
        clue: 'mine',
        result: emptyResult,
        ownerWindowId: 42,
        ownerSessionId: 3
      }
    })

    const { consumeVoiceRecallHandoff } =
      await import('@/infrastructure/storage/voice-recall-handoff-storage')

    await expect(consumeVoiceRecallHandoff({ windowId: 7 })).resolves.toBeNull()
    expect(sessionRemove).not.toHaveBeenCalled()
  })

  it('consume：窗口匹配 → remove 并返回载荷（含归属字段）', async () => {
    sessionGet.mockResolvedValue({
      'yiveno.voiceRecallHandoff': {
        kind: 'restore_clue',
        clue: 'keep',
        ownerWindowId: 7,
        ownerSessionId: 9
      }
    })

    const { consumeVoiceRecallHandoff } =
      await import('@/infrastructure/storage/voice-recall-handoff-storage')

    await expect(consumeVoiceRecallHandoff({ windowId: 7 })).resolves.toEqual({
      kind: 'restore_clue',
      clue: 'keep',
      ownerWindowId: 7,
      ownerSessionId: 9
    })
    expect(sessionRemove).toHaveBeenCalledWith('yiveno.voiceRecallHandoff')
  })

  it('write：写入 ownerWindowId + ownerSessionId', async () => {
    const { writeVoiceRecallHandoff } =
      await import('@/infrastructure/storage/voice-recall-handoff-storage')
    await writeVoiceRecallHandoff({
      kind: 'start_dictation',
      ownerWindowId: 11,
      ownerSessionId: 2
    })
    expect(sessionSet).toHaveBeenCalledWith({
      'yiveno.voiceRecallHandoff': {
        kind: 'start_dictation',
        ownerWindowId: 11,
        ownerSessionId: 2
      }
    })
  })
})

describe('useSidepanelVoice New find 世代作废在途 handoff', () => {
  beforeEach(() => {
    vi.resetModules()
  })

  it('apply 途中 bumpHandoffConsumerGeneration → 不回填 composer（跨 New find）', async () => {
    let resolveCommit: (() => void) | undefined
    const commitSendTurn = vi.fn(
      () =>
        new Promise<void>(resolve => {
          resolveCommit = resolve
        })
    )
    const clue = ref('')

    const { useSidepanelVoice } = await import('@/pages/sidepanel/use-sidepanel-voice')
    const voice = useSidepanelVoice({
      clue,
      clueInputRef: ref(null),
      commitSendTurnBox: { current: commitSendTurn }
    })

    const applyPromise = voice.applyVoiceRecallHandoff({
      kind: 'show_result',
      clue: 'stale-cross-session',
      result: emptyResult,
      restoreComposerClue: true,
      ownerWindowId: 7,
      ownerSessionId: 1
    })
    await nextTick()
    expect(commitSendTurn).toHaveBeenCalled()

    // New find：抬世代，作废在途 apply 的后续副作用
    voice.bumpHandoffConsumerGeneration()
    clue.value = ''
    resolveCommit!()
    await applyPromise

    expect(clue.value).toBe('')
    expect(voice.getHandoffConsumerGenerationForTests()).toBeGreaterThan(0)
  })
})
