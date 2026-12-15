/**
 * 正式会话 HTTP 401 → 既有 device_invalid 串行回迁。
 * Settings / 设备等读路径共用；禁止各 handler 自造第二套清理。
 * 网络不确定 / 非 401 不调用；无 device+binding 不入队。
 */

import { enqueueDeviceInvalidRemap } from '@/infrastructure/auth/device-invalid-remap'
import { getAccountBinding } from '@/infrastructure/identity/local-profile-service'
import { getDeviceSession } from '@/infrastructure/identity/device-session-service'
import { FetchFailureError } from '@/infrastructure/logging/fetch-failure'
import { logger } from '@/infrastructure/logging/logger'

/**
 * 若 error 为正式会话 401，入队整包回迁；否则 no-op。
 * @returns 是否已触发 remap 入队
 */
export async function maybeEnqueueFormalSession401Remap(
  error: unknown,
  reasonFallback = 'device_token_unauthorized'
): Promise<boolean> {
  if (!(error instanceof FetchFailureError) || error.status !== 401) {
    return false
  }
  // 网络/超时类已在 FetchFailureError 分流；此处仅 HTTP 401
  const device = await getDeviceSession()
  const binding = await getAccountBinding()
  if (!device?.deviceToken || !binding?.accountId) {
    return false
  }
  const reason =
    typeof error.message === 'string' && error.message.trim().length > 0
      ? error.message.trim()
      : reasonFallback
  try {
    await enqueueDeviceInvalidRemap({
      deviceSession: device,
      accountId: binding.accountId,
      reason
    })
    return true
  } catch (remapError) {
    logger.warn('Auth', '正式会话 401 入队 device_invalid 失败', {
      reason,
      error: remapError instanceof Error ? remapError.message : String(remapError)
    })
    return false
  }
}
