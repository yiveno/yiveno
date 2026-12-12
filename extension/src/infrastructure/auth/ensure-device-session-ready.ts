/**
 * SW 启动 / GET_AUTH_STATE / 云端需求：确保设备会话就绪。
 * 批 D：只读已有 device；不再 migrate legacy auth_session。
 */

import type { DeviceSession } from '@/core/identity/device-session'
import { getDeviceSession } from '@/infrastructure/identity/device-session-service'

export type EnsureDeviceSessionReadyResult = {
  device: DeviceSession | null
  /** 备注（日志用） */
  note: string
}

let ensureInflight: Promise<EnsureDeviceSessionReadyResult> | null = null

async function runEnsureDeviceSessionReady(): Promise<EnsureDeviceSessionReadyResult> {
  const existing = await getDeviceSession()
  if (existing) {
    return { device: existing, note: 'already_device' }
  }
  return { device: null, note: 'no_device' }
}

/**
 * 幂等 + single-flight：只读已有 device，永不创建会话。
 */
export async function ensureDeviceSessionReady(): Promise<EnsureDeviceSessionReadyResult> {
  if (ensureInflight) {
    return ensureInflight
  }
  ensureInflight = runEnsureDeviceSessionReady().finally(() => {
    ensureInflight = null
  })
  return ensureInflight
}
