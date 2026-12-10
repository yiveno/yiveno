import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import {
  clearOtpResendCooldown,
  markOtpResendCooldown,
  OTP_RESEND_COOLDOWN_SEC,
  peekOtpResendCooldown,
  remainingOtpResendSecFor
} from './otp-resend-cooldown'

/**
 * Map stub：website vitest 默认 node 环境；本机 Node 26 偶有实验性 sessionStorage，
 * CI（无该全局）裸调 sessionStorage.clear 会 ReferenceError。用例级安装/恢复，不改全仓环境。
 */
function createStubStorage(): Storage {
  const map = new Map<string, string>()
  return {
    get length() {
      return map.size
    },
    clear() {
      map.clear()
    },
    getItem(key: string) {
      return map.has(key) ? (map.get(key) as string) : null
    },
    key() {
      return null
    },
    removeItem(key: string) {
      map.delete(key)
    },
    setItem(key: string, value: string) {
      map.set(key, value)
    }
  }
}

describe('otp-resend-cooldown', () => {
  beforeEach(() => {
    vi.stubGlobal('sessionStorage', createStubStorage())
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-10-27T12:00:00.000Z'))
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  test('mark 后同邮箱可读剩余秒；不同邮箱为 0', () => {
    markOtpResendCooldown('CQW@Example.COM', 60)
    expect(remainingOtpResendSecFor('cqw@example.com')).toBe(60)
    expect(remainingOtpResendSecFor('other@example.com')).toBe(0)
    const peek = peekOtpResendCooldown()
    expect(peek).toEqual({ email: 'cqw@example.com', remainingSec: 60 })
  })

  test('时间流逝后剩余减少；过期清键', () => {
    markOtpResendCooldown('a@b.co', OTP_RESEND_COOLDOWN_SEC)
    vi.advanceTimersByTime(15_000)
    expect(remainingOtpResendSecFor('a@b.co')).toBe(45)
    vi.advanceTimersByTime(50_000)
    expect(remainingOtpResendSecFor('a@b.co')).toBe(0)
    expect(peekOtpResendCooldown()).toBeNull()
  })

  test('clear 立刻清零', () => {
    markOtpResendCooldown('a@b.co')
    clearOtpResendCooldown()
    expect(remainingOtpResendSecFor('a@b.co')).toBe(0)
  })
})
