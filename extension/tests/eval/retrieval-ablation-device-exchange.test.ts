/**
 * JWT→ydt_ 兑换解析单测（无网络、无 secret）。
 */
import { describe, expect, it } from 'vitest'
import {
  isYdtDeviceTokenFormat,
  parseDeviceRegisterSuccessBody
} from './retrieval-ablation-device-exchange'

const SAMPLE_YDT = `ydt_${'a'.repeat(64)}`

describe('retrieval-ablation-device-exchange', () => {
  it('isYdtDeviceTokenFormat 接受 ydt_+64hex', () => {
    expect(isYdtDeviceTokenFormat(SAMPLE_YDT)).toBe(true)
    expect(isYdtDeviceTokenFormat('eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.x.y')).toBe(false)
    expect(isYdtDeviceTokenFormat('ytt_' + 'b'.repeat(64))).toBe(false)
  })

  it('parseDeviceRegisterSuccessBody 抽出 deviceToken', () => {
    const parsed = parseDeviceRegisterSuccessBody({
      success: true,
      data: {
        deviceToken: SAMPLE_YDT,
        deviceId: 'dev-1',
        userId: 'user-1'
      }
    })
    expect(parsed.ok).toBe(true)
    if (parsed.ok) {
      expect(parsed.deviceToken).toBe(SAMPLE_YDT)
      expect(parsed.deviceId).toBe('dev-1')
      expect(parsed.userId).toBe('user-1')
    }
  })

  it('parseDeviceRegisterSuccessBody 拒绝非 ydt_', () => {
    const parsed = parseDeviceRegisterSuccessBody({
      success: true,
      data: {
        deviceToken: 'not-a-device-token',
        deviceId: 'dev-1',
        userId: 'user-1'
      }
    })
    expect(parsed.ok).toBe(false)
    if (!parsed.ok) {
      expect(parsed.detail).toBe('device_register_missing_or_invalid_ydt')
    }
  })

  it('parseDeviceRegisterSuccessBody 透传 error 字段', () => {
    const parsed = parseDeviceRegisterSuccessBody({
      success: false,
      error: 'anonymous_signup_disabled'
    })
    expect(parsed.ok).toBe(false)
    if (!parsed.ok) {
      expect(parsed.detail).toBe('anonymous_signup_disabled')
    }
  })
})
