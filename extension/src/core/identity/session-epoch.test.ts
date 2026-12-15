import { beforeEach, describe, expect, it, vi } from 'vitest'

import {
  bumpSessionEpoch,
  captureSessionEpochContext,
  getSessionEpoch,
  isSessionEpochCurrent,
  onSessionEpochBump,
  resetSessionEpochForTests
} from '@/core/identity/session-epoch'

describe('session-epoch', () => {
  beforeEach(() => {
    resetSessionEpochForTests()
  })

  it('初始为 0，bump 单调递增', () => {
    expect(getSessionEpoch()).toBe(0)
    expect(bumpSessionEpoch('account_bind')).toBe(1)
    expect(bumpSessionEpoch('sign_out')).toBe(2)
    expect(getSessionEpoch()).toBe(2)
  })

  it('捕获上下文后 bump → isSessionEpochCurrent 为 false', () => {
    const ctx = captureSessionEpochContext('acct-a')
    expect(ctx).toEqual({ epoch: 0, accountId: 'acct-a' })
    bumpSessionEpoch('account_switch')
    expect(isSessionEpochCurrent(ctx.epoch)).toBe(false)
  })

  it('onSessionEpochBump 在递增后回调', () => {
    const listener = vi.fn()
    const unsub = onSessionEpochBump(listener)
    bumpSessionEpoch('sign_out')
    expect(listener).toHaveBeenCalledWith(1, 'sign_out')
    unsub()
    bumpSessionEpoch('sign_out')
    expect(listener).toHaveBeenCalledTimes(1)
  })
})
