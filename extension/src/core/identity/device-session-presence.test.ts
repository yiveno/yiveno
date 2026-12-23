/**
 * DEVICE_SESSION newValue 是否表示仍有会话。
 */
import { describe, expect, it } from 'vitest'

import { isDeviceSessionNewValuePresent } from '@/core/identity/device-session-presence'

describe('isDeviceSessionNewValuePresent', () => {
  it('null / undefined / 非对象 → false（退登清空）', () => {
    expect(isDeviceSessionNewValuePresent(null)).toBe(false)
    expect(isDeviceSessionNewValuePresent(undefined)).toBe(false)
    expect(isDeviceSessionNewValuePresent('')).toBe(false)
    expect(isDeviceSessionNewValuePresent(0)).toBe(false)
  })

  it('空对象 → false', () => {
    expect(isDeviceSessionNewValuePresent({})).toBe(false)
  })

  it('非空会话对象 → true（登录 / 换票）', () => {
    expect(
      isDeviceSessionNewValuePresent({
        deviceToken: 'ydt_x',
        userId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
      })
    ).toBe(true)
  })
})
