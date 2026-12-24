import { describe, expect, it } from 'vitest'

import { shouldShowEmailInvalidHint } from './login-email-hint'

describe('shouldShowEmailInvalidHint', () => {
  it('首屏空邮箱 / 未触碰 → 不提示', () => {
    expect(
      shouldShowEmailInvalidHint({
        emailRaw: '',
        fieldTouched: false,
        submitAttempted: false,
        isValid: false
      })
    ).toBe(false)
  })

  it('失焦但空串 → 不提示', () => {
    expect(
      shouldShowEmailInvalidHint({
        emailRaw: '   ',
        fieldTouched: true,
        submitAttempted: false,
        isValid: false
      })
    ).toBe(false)
  })

  it('失焦且非法邮箱 → 提示', () => {
    expect(
      shouldShowEmailInvalidHint({
        emailRaw: 'not-an-email',
        fieldTouched: true,
        submitAttempted: false,
        isValid: false
      })
    ).toBe(true)
  })

  it('提交尝试且非法 → 提示', () => {
    expect(
      shouldShowEmailInvalidHint({
        emailRaw: 'x@',
        fieldTouched: false,
        submitAttempted: true,
        isValid: false
      })
    ).toBe(true)
  })

  it('合法邮箱 → 不提示', () => {
    expect(
      shouldShowEmailInvalidHint({
        emailRaw: 'a@b.co',
        fieldTouched: true,
        submitAttempted: true,
        isValid: true
      })
    ).toBe(false)
  })
})
