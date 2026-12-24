/**
 * device_invalid 回迁端口：infra 经此回调 application，禁静态 import application。
 * background bootstrap 注册 enqueueDeviceInvalidRemap。
 */

import type { DeviceSession } from '@/core/identity/device-session'

export type DeviceInvalidRemapPortInput = {
  deviceSession: DeviceSession
  accountId: string
  reason: string
}

type DeviceInvalidRemapPort = (input: DeviceInvalidRemapPortInput) => Promise<unknown>

let port: DeviceInvalidRemapPort | null = null

/** 注册回迁实现（通常在 SW bootstrap）。 */
export function setDeviceInvalidRemapPort(next: DeviceInvalidRemapPort | null): void {
  port = next
}

/** 触发回迁；未注册则 no-op 返回 false。 */
export async function requestDeviceInvalidRemap(
  input: DeviceInvalidRemapPortInput
): Promise<boolean> {
  if (!port) {
    return false
  }
  await port(input)
  return true
}
