/**
 * 滚动样本窗：三触发条件、同 buildId 去重、恢复重置。
 */
import { describe, expect, it } from 'vitest'

import { recordLinkOutcome } from '@/infrastructure/debug/link-failure-rate/rolling-window'
import { createEmptyLinkState } from '@/infrastructure/debug/link-failure-rate/types'

const BUILD = 'build-test-1'

describe('link-failure-rate rolling-window', () => {
  it('3/10 失败率仅 30%：比率条件不触发（需连败或≥40%）', () => {
    const state = createEmptyLinkState()
    // 穿插避免连败 3：成功夹失败 → 3 失败 / 10 = 30%
    const seq = [true, true, false, true, false, true, true, false, true, true]
    let last = recordLinkOutcome(state, BUILD, {
      counted: true,
      ok: seq[0]!,
      cause: seq[0] ? null : 'network'
    })
    for (let i = 1; i < seq.length; i++) {
      last = recordLinkOutcome(last.state, BUILD, {
        counted: true,
        ok: seq[i]!,
        cause: seq[i] ? null : 'network'
      })
    }
    expect(last.state.samples.filter(s => !s.ok)).toHaveLength(3)
    expect(last.state.samples).toHaveLength(10)
    expect(last.shouldEmit).toBe(false)
    expect(last.trigger).toBeNull()
  })

  it('失败≥3 且占比≥40%：穿插失败避免先被连败触发', () => {
    const state = createEmptyLinkState()
    // 6 成功 + 4 失败穿插 → 最终 10 条、失败率 40%；末条失败触发比率条件
    const seq = [true, false, true, false, true, true, false, true, true, false]
    let last = recordLinkOutcome(state, BUILD, {
      counted: true,
      ok: seq[0]!,
      cause: seq[0] ? null : 'timeout'
    })
    for (let i = 1; i < seq.length; i++) {
      last = recordLinkOutcome(last.state, BUILD, {
        counted: true,
        ok: seq[i]!,
        cause: seq[i] ? null : 'timeout'
      })
    }
    expect(last.shouldEmit).toBe(true)
    expect(last.trigger?.failureCount).toBe(4)
    expect(last.trigger?.failureRate).toBe(0.4)
  })

  it('连续失败 3 次触发（窗未满亦可）', () => {
    const state = createEmptyLinkState()
    let last = recordLinkOutcome(state, BUILD, {
      counted: true,
      ok: false,
      cause: 'provider_error'
    })
    expect(last.shouldEmit).toBe(false)
    last = recordLinkOutcome(last.state, BUILD, {
      counted: true,
      ok: false,
      cause: 'provider_error'
    })
    expect(last.shouldEmit).toBe(false)
    last = recordLinkOutcome(last.state, BUILD, {
      counted: true,
      ok: false,
      cause: 'provider_error'
    })
    expect(last.shouldEmit).toBe(true)
    expect(last.trigger?.consecutiveFailures).toBe(3)
  })

  it('同 buildId 不重复报；连续成功 2 次后可再报', () => {
    const state = createEmptyLinkState()
    let last = recordLinkOutcome(state, BUILD, {
      counted: true,
      ok: false,
      cause: 'network'
    })
    last = recordLinkOutcome(last.state, BUILD, { counted: true, ok: false, cause: 'network' })
    last = recordLinkOutcome(last.state, BUILD, { counted: true, ok: false, cause: 'network' })
    expect(last.shouldEmit).toBe(true)

    last = recordLinkOutcome(last.state, BUILD, { counted: true, ok: false, cause: 'network' })
    expect(last.shouldEmit).toBe(false)

    last = recordLinkOutcome(last.state, BUILD, { counted: true, ok: true, cause: null })
    expect(last.state.reportedForBuildId).toBe(BUILD)
    last = recordLinkOutcome(last.state, BUILD, { counted: true, ok: true, cause: null })
    expect(last.state.reportedForBuildId).toBeNull()

    // 恢复后窗内仍可能超阈：下一次计入失败应立即再报（不必再攒连败 3）
    last = recordLinkOutcome(last.state, BUILD, { counted: true, ok: false, cause: 'network' })
    expect(last.shouldEmit).toBe(true)
    last = recordLinkOutcome(last.state, BUILD, { counted: true, ok: false, cause: 'network' })
    expect(last.shouldEmit).toBe(false)
  })

  it('预期失败不计入分子分母，只备查', () => {
    let state = createEmptyLinkState()
    for (let i = 0; i < 5; i++) {
      const r = recordLinkOutcome(state, BUILD, {
        counted: false,
        ok: false,
        cause: 'auth',
        excludedFamily: 'auth'
      })
      state = r.state
      expect(r.shouldEmit).toBe(false)
    }
    expect(state.samples).toHaveLength(0)
    expect(state.excludedByFamily.auth).toBe(5)
  })
})
