/**
 * 可见进展：finish 同步立即清；flushGeneration 防连续 Recall 双 flush 踩踏。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ref } from 'vue'

import {
  RECALL_VISIBLE_PROGRESS_REVEAL_MS,
  RECALL_VISIBLE_PROGRESS_STAGE_MIN_DWELL_MS
} from '@/core/recall/visible-progress'
import { useRecallVisibleProgress } from '@/pages/sidepanel/use-recall-visible-progress'

describe('useRecallVisibleProgress · finish 与竞态', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('未揭示快速 finish：立即清进度', () => {
    const isRecallRefreshing = ref(true)
    const api = useRecallVisibleProgress({
      isRecallRefreshing,
      recordWaitAbandoned: vi.fn()
    })

    api.startRecallVisibleProgressUi('req-fast')
    api.enqueueRecallVisibleProgressStage('understanding')

    api.finishRecallVisibleProgressUi()
    expect(api.recallProgressRequestId.value).toBeNull()
  })

  it('已揭示 finish：立即清进度，不等待剩余阶段驻留', async () => {
    const isRecallRefreshing = ref(true)
    const api = useRecallVisibleProgress({
      isRecallRefreshing,
      recordWaitAbandoned: vi.fn()
    })

    api.startRecallVisibleProgressUi('req-slow')
    await vi.advanceTimersByTimeAsync(RECALL_VISIBLE_PROGRESS_REVEAL_MS)

    api.enqueueRecallVisibleProgressStage('understanding')
    api.enqueueRecallVisibleProgressStage('narrowing')

    api.finishRecallVisibleProgressUi()
    expect(api.recallProgressRequestId.value).toBeNull()
  })

  it('连续 Recall：clear 后在途 dwell 不得踩踏新一轮', async () => {
    const isRecallRefreshing = ref(true)
    const api = useRecallVisibleProgress({
      isRecallRefreshing,
      recordWaitAbandoned: vi.fn()
    })

    api.startRecallVisibleProgressUi('req-1')
    await vi.advanceTimersByTimeAsync(RECALL_VISIBLE_PROGRESS_REVEAL_MS)
    api.enqueueRecallVisibleProgressStage('understanding')
    api.enqueueRecallVisibleProgressStage('narrowing')

    // 第一轮 finish（clear + generation++），立刻开第二轮
    api.finishRecallVisibleProgressUi()
    api.startRecallVisibleProgressUi('req-2')
    await vi.advanceTimersByTimeAsync(RECALL_VISIBLE_PROGRESS_REVEAL_MS)
    api.enqueueRecallVisibleProgressStage('understanding')

    // 推进旧 dwell 定时器：不得把 req-2 清掉或写回旧阶段队列副作用
    await vi.advanceTimersByTimeAsync(RECALL_VISIBLE_PROGRESS_STAGE_MIN_DWELL_MS * 3)
    expect(api.recallProgressRequestId.value).toBe('req-2')
  })
})
