/**
 * 可见进展 finish：结果到达即清进度；最小驻留只约束等待期阶段展示。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ref } from 'vue'

import { RECALL_VISIBLE_PROGRESS_REVEAL_MS } from '@/core/recall/visible-progress'
import { useRecallVisibleProgress } from '@/pages/sidepanel/use-recall-visible-progress'

describe('useRecallVisibleProgress · finish 不延迟结果', () => {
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

  it('已揭示 finish：立即 resolve，不等待剩余阶段驻留', async () => {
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

    // 结果已到：不得因 STAGE_MIN_DWELL 推迟 finish
    await vi.advanceTimersByTimeAsync(0)
    await finishPromise
    expect(finished).toBe(true)
    expect(api.recallProgressRequestId.value).toBeNull()
  })

  it('等待期 enqueue 仍按最小驻留 pacing，finish 可立即打断', async () => {
    const isRecallRefreshing = ref(true)
    const api = useRecallVisibleProgress({
      isRecallRefreshing,
      recordWaitAbandoned: vi.fn()
    })

    api.startRecallVisibleProgressUi('req-wait')
    await vi.advanceTimersByTimeAsync(RECALL_VISIBLE_PROGRESS_REVEAL_MS)

    api.enqueueRecallVisibleProgressStage('understanding')
    api.enqueueRecallVisibleProgressStage('narrowing')

    // 等待期：进度 request 仍在（驻留 pacing 未清）
    await vi.advanceTimersByTimeAsync(0)
    expect(api.recallProgressRequestId.value).toBe('req-wait')

    // 结果到达：finish 立即清掉，无需等剩余 dwell
    await api.finishRecallVisibleProgressUi()
    expect(api.recallProgressRequestId.value).toBeNull()
  })
})
