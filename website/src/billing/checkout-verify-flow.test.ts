import { describe, expect, it } from 'vitest'

import {
  CHECKOUT_CONFIRM_MAX_ATTEMPTS,
  classifyVerifyHttpStatus,
  nextCheckoutConfirmDelayMs,
  reduceCheckoutVerifyAttempt
} from './checkout-verify-flow'

describe('classifyVerifyHttpStatus', () => {
  it('2xx → ok_candidate；5xx/429/408 → transient；其它 → failed', () => {
    expect(classifyVerifyHttpStatus(200)).toBe('ok_candidate')
    expect(classifyVerifyHttpStatus(502)).toBe('transient')
    expect(classifyVerifyHttpStatus(503)).toBe('transient')
    expect(classifyVerifyHttpStatus(429)).toBe('transient')
    expect(classifyVerifyHttpStatus(408)).toBe('transient')
    expect(classifyVerifyHttpStatus(403)).toBe('failed')
    expect(classifyVerifyHttpStatus(404)).toBe('failed')
    expect(classifyVerifyHttpStatus(400)).toBe('failed')
  })
})

describe('nextCheckoutConfirmDelayMs', () => {
  it('有上限：达 MAX 返回 null，禁止永久 confirming', () => {
    expect(nextCheckoutConfirmDelayMs(0)).toBeTypeOf('number')
    expect(nextCheckoutConfirmDelayMs(CHECKOUT_CONFIRM_MAX_ATTEMPTS - 1)).toBeTypeOf('number')
    expect(nextCheckoutConfirmDelayMs(CHECKOUT_CONFIRM_MAX_ATTEMPTS)).toBeNull()
  })
})

describe('reduceCheckoutVerifyAttempt', () => {
  const sub = 'sub_Iuaq622bbmmfOGrVTqdXv'

  it('瞬态错后未超限 → pending 且保留 subscription_id', () => {
    const r = reduceCheckoutVerifyAttempt({
      outcome: 'transient',
      attemptCompleted: 0,
      subscriptionId: sub
    })
    expect(r.hint).toBe('pending')
    expect(r.terminalFailed).toBe(false)
    expect(r.nextDelayMs).toBeTypeOf('number')
    expect(r.subscriptionId).toBe(sub)
  })

  it('瞬态错超限 → 诚实 failed，仍保留 subscription_id', () => {
    const r = reduceCheckoutVerifyAttempt({
      outcome: 'transient',
      attemptCompleted: CHECKOUT_CONFIRM_MAX_ATTEMPTS,
      subscriptionId: sub
    })
    expect(r.hint).toBe('failed')
    expect(r.terminalFailed).toBe(true)
    expect(r.nextDelayMs).toBeNull()
    expect(r.subscriptionId).toBe(sub)
  })

  it('确定性 failed → failed，不报 confirming', () => {
    const r = reduceCheckoutVerifyAttempt({
      outcome: 'failed',
      attemptCompleted: 0,
      subscriptionId: sub
    })
    expect(r.hint).toBe('failed')
    expect(r.terminalFailed).toBe(true)
    expect(r.nextDelayMs).toBeNull()
  })

  it('ok → 可继续 pending 轮询（调用方再查 Pro）', () => {
    const r = reduceCheckoutVerifyAttempt({
      outcome: 'ok',
      attemptCompleted: 0,
      subscriptionId: sub
    })
    expect(r.hint).toBe('pending')
    expect(r.terminalFailed).toBe(false)
    expect(r.subscriptionId).toBe(sub)
  })
})
