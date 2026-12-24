import { z } from 'zod'
import { STORAGE_KEYS } from '@yiveno/types'

/**
 * 扩展侧持久化的设备会话（D 方案 device token）。
 * 不存 Supabase access/refresh；Bearer 仅用 deviceToken。
 * 权威：yiveno-docs/specs/auth/device-token-design.md §1.4 / §4。
 * 旧落盘若含遗留匿名标记字段，Zod 默认 strip 未知键，不报错。
 */
export const DeviceSessionSchema = z.object({
  /** Worker 签发的 opaque device token（含 `ydt_` 前缀） */
  deviceToken: z.string().min(32),
  /** Worker 设备行主键 */
  deviceId: z.uuid(),
  /** 账号 UUID */
  userId: z.uuid(),
  email: z.email().optional(),
  avatarUrl: z.url().optional(),
  displayName: z.string().optional(),
  /**
   * @deprecated Batch 1A：称呼已迁 `yiveno.data.account.preferred_name` 信封。
   * 读路径兼容旧落盘；写路径须剥离，device_session 只保留凭证字段。
   */
  preferredName: z.string().optional(),
  /** 本机写入该会话的时间（ISO） */
  createdAt: z.string().datetime()
})

export type DeviceSession = z.infer<typeof DeviceSessionSchema>

/** chrome.storage.local 键名（替换旧 `yiveno:auth_session`）。 */
export const DEVICE_SESSION_STORAGE_KEY = STORAGE_KEYS.DEVICE_SESSION

/** 日志用：只暴露 token 末 4 字符。 */
export function maskDeviceTokenForLog(deviceToken: string): string {
  if (deviceToken.length <= 4) {
    return '****'
  }
  return `…${deviceToken.slice(-4)}`
}
