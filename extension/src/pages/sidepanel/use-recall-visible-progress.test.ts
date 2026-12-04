/**
 * 可见进展 finish 门控：未揭示快收尾；已揭示才排空驻留。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ref } from 'vue'

import {
  RECALL_VISIBLE_PROGRESS_REVEAL_MS,
  RECALL_VISIBLE_PROGRESS_STAGE_MIN_DWELL_MS
} from '@/core/recall/visible-progress'
import { useRecallVisibleProgress } from '@/pages/sidepanel/use-recall-visible-progress'

describe('useRecallVisibleProgress · finish 排空门控', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('未揭示快速 finish：立即 resolve 且无阶段驻留', async () => {
    const isRecallRefreshing = ref(true)
    const api = useRecallVisibleProgress({
      isRecallRefreshing,
      recordWaitAbandoned: vi.fn()
    })

    api.startRecallVisibleProgressUi('req-fast')
    api.enqueueRecallVisibleProgressStage('understanding')
    api.enqueueMissingVisibleProgressStages(['narrowing', 'checking'])

    let finished = false
    const finishPromise = api.finishRecallVisibleProgressUi().then(() => {
      finished = true
    })

    // 不推进 dwell / reveal 定时器也应立刻结束
    await finishPromise
    expect(finished).toBe(true)
    expect(api.recallProgressRequestId.value).toBeNull()
    expect(api.recallPendingSteps.value).toEqual([])
    expect(api.recallPendingLabel.value).toBe('')
  })

  it('已揭示 finish：仍排空剩余阶段', async () => {
    const isRecallRefreshing = ref(true)
    const api = useRecallVisibleProgress({
      isRecallRefreshing,
      recordWaitAbandoned: vi.fn()
    })

    api.startRecallVisibleProgressUi('req-slow')
    await vi.advanceTimersByTimeAsync(RECALL_VISIBLE_PROGRESS_REVEAL_MS)

    api.enqueueRecallVisibleProgressStage('understanding')
    api.enqueueMissingVisibleProgressStages(['narrowing', 'checking'])

    let finished = false
    const finishPromise = api.finishRecallVisibleProgressUi().then(() => {
      finished = true
    })

    // 揭示后须等剩余阶段 dwell，未推进前不得结束
    await vi.advanceTimersByTimeAsync(0)
    expect(finished).toBe(false)

    await vi.advanceTimersByTimeAsync(RECALL_VISIBLE_PROGRESS_STAGE_MIN_DWELL_MS * 3)
    await finishPromise
    expect(finished).toBe(true)
    expect(api.recallProgressRequestId.value).toBeNull()
  })
})
