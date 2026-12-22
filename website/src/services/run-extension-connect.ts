/**
 * 官网已登录时：用本浏览器会话 mint+handoff 接到扩展。
 * 供 UI 桥零导航 Connect 与 `/login?connect_extension=1` 共用。
 *
 * 不变量：跨 Tab 互斥（navigator.locks）+ 请求 nonce，保证 device-register 只调一次；
 * 回滚只撤本次 nonce 签发的票。
 */

import { getSession } from './auth'
import {
  clearExtensionConnectParams,
  extractProfileFromUserMetadata,
  registerAndHandoffDeviceToExtension,
  primeExtensionConnectPending
} from './extension-auth-handoff'
import { publishWebsiteConnectAck, publishWebsiteConnectResult } from './ui-bridge'

export type ExtensionConnectStatus =
  'ok' | 'failed' | 'account_mismatch' | 'no_session' | 'busy' | 'device_token_rejected'

/** 跨 Tab Connect 锁名（Web Locks；同源官网标签共享）。 */
const EXTENSION_CONNECT_LOCK_NAME = 'yiveno-extension-connect'

/** 单 Tab 回退锁（无 navigator.locks 时）。 */
let connectInFlight = false

/** 测试用：复位单 Tab 锁。 */
export function resetExtensionConnectInFlightForTests(): void {
  connectInFlight = false
}

async function runWithConnectMutex<T>(task: () => Promise<T>): Promise<T | 'busy'> {
  const locks = typeof navigator !== 'undefined' ? navigator.locks : undefined
  if (locks && typeof locks.request === 'function') {
    // ifAvailable：其它 Tab 已持锁 → 立刻 busy，避免并发 device-register 互删票
    const outcome = await locks.request(
      EXTENSION_CONNECT_LOCK_NAME,
      { mode: 'exclusive', ifAvailable: true },
      async (lock): Promise<T | 'busy'> => {
        if (lock === null) {
          return 'busy'
        }
        return task()
      }
    )
    return outcome
  }

  if (connectInFlight) {
    return 'busy'
  }
  connectInFlight = true
  try {
    return await task()
  } finally {
    connectInFlight = false
  }
}

/**
 * 执行一次 Connect（不踢官网会话；取消挤掉只清 pending）。
 * @param extensionId chrome.runtime.id
 * @param options.announceViaBridge 是否经 Port 发 ack/result（URL 回退路径可 false，扩展靠 handoff）
 */
export async function runExtensionConnectFromWebsite(
  extensionId: string,
  options: { announceViaBridge?: boolean } = {}
): Promise<ExtensionConnectStatus> {
  const announce = options.announceViaBridge !== false
  const trimmed = extensionId.trim()
  if (!trimmed) {
    if (announce) {
      publishWebsiteConnectResult('failed')
    }
    return 'failed'
  }

  const connectNonce =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `connect-${Date.now()}-${Math.random().toString(36).slice(2)}`

  const outcome = await runWithConnectMutex(async (): Promise<ExtensionConnectStatus> => {
    if (announce) {
      publishWebsiteConnectAck()
    }
    primeExtensionConnectPending(trimmed)

    const session = await getSession()
    if (!session?.access_token || !session.user?.id) {
      clearExtensionConnectParams()
      if (announce) {
        publishWebsiteConnectResult('no_session')
      }
      return 'no_session'
    }

    const profile = extractProfileFromUserMetadata(
      session.user.user_metadata as Record<string, unknown> | undefined
    )
    const result = await registerAndHandoffDeviceToExtension({
      websiteAccessToken: session.access_token,
      userId: session.user.id,
      connectNonce,
      ...(session.user.email ? { email: session.user.email } : {}),
      ...profile
    })

    if (result.status === 'account_mismatch') {
      clearExtensionConnectParams()
      if (announce) {
        publishWebsiteConnectResult('account_mismatch')
      }
      return 'account_mismatch'
    }

    if (result.status !== 'ok') {
      clearExtensionConnectParams()
      if (result.status === 'failed' && result.error === 'device_token_rejected') {
        if (announce) {
          publishWebsiteConnectResult('device_token_rejected')
        }
        return 'device_token_rejected'
      }
      if (announce) {
        publishWebsiteConnectResult('failed')
      }
      return 'failed'
    }

    if (announce) {
      publishWebsiteConnectResult('ok')
    }
    return 'ok'
  })

  if (outcome === 'busy') {
    if (announce) {
      publishWebsiteConnectAck()
      publishWebsiteConnectResult('busy')
    }
    return 'busy'
  }
  return outcome
}
