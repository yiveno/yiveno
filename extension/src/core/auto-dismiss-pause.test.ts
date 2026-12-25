/**
 * 自动消失暂停控制器：Toast / 语音横幅共用单点。
 */
import { describe, expect, it } from 'vitest'

import {
  armAutoDismiss,
  createAutoDismissPauseState,
  pauseAutoDismiss,
  resetAutoDismissPause,
  resumeAutoDismiss
} from '@/core/auto-dismiss-pause'

describe('auto-dismiss-pause', () => {
  it('arm → pause 冻结剩余 → resume 返回剩余', () => {
    const state = createAutoDismissPauseState(6000)
    const now = 1_000_000
    expect(armAutoDismiss(state, 6000, now)).toBe(6000)
    expect(state.deadlineMs).toBe(now + 6000)

    pauseAutoDismiss(state, now + 2000)
    expect(state.deadlineMs).toBeNull()
    expect(state.remainingMs).toBe(4000)
    expect(state.pauseDepth).toBe(1)

    expect(resumeAutoDismiss(state)).toBe(4000)
    expect(state.pauseDepth).toBe(0)
  })

  it('叠加深暂停：仅最外层 resume 才返回 remaining', () => {
    const state = createAutoDismissPauseState(3000)
    armAutoDismiss(state, 3000, 0)
    pauseAutoDismiss(state, 500)
    pauseAutoDismiss(state, 600)
    expect(state.pauseDepth).toBe(2)
    expect(resumeAutoDismiss(state)).toBeNull()
    expect(state.pauseDepth).toBe(1)
    expect(resumeAutoDismiss(state)).toBe(2500)
  })

  it('reset 清深度与 deadline', () => {
    const state = createAutoDismissPauseState(6000)
    armAutoDismiss(state, 6000, 0)
    pauseAutoDismiss(state, 100)
    resetAutoDismissPause(state, 6000)
    expect(state).toEqual({
      deadlineMs: null,
      remainingMs: 6000,
      pauseDepth: 0
    })
  })
})
