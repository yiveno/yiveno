/**
 * 官网已登录时：用本浏览器会话 mint+handoff 接到扩展。
 * 供 `/login?connect_extension=1` 与结账回跳 pending 共用。
 * 本批已拆常驻 UI 桥：不再发 Port ack/result（扩展靠 handoff / STATUS_PROBE）。
 *
 * 不变量：跨 Tab 互斥（navigator.locks）+ 请求 nonce，保证 device-register 只调一次；
 * 回滚只撤本次 nonce 签发的票。
 *
 * 后到 Tab：锁 ifAvailable → busy 时不二次 register；等先到放锁（或单 Tab 回退等
 * in-flight 结束）后 STATUS_PROBE——同账号 → ok；异账号 → account_mismatch；
 * 不可达 / 未登录 / 旧回包无 userId → failed（不得误判成功）。
 */

import { getSession } from './auth'
import {
  clearExtensionConnectParams,
  extractProfileFromUserMetadata,
  probeExtensionAuthStatus,
  registerAndHandoffDeviceToExtension,
  primeExtensionConnectPending
} from './extension-auth-handoff'

export type ExtensionConnectStatus =
  'ok' | 'failed' | 'account_mismatch' | 'no_session' | 'busy' | 'device_token_rejected'

/** 跨 Tab Connect 锁名（Web Locks；同源官网标签共享）。 */
const EXTENSION_CONNECT_LOCK_NAME = 'yiveno-extension-connect'

/** 单 Tab 回退锁（无 navigator.locks 时）。 */
let connectInFlight = false

/** 无 locks 时后到 Tab 等待先到结束的轮询间隔。 */
const IN_FLIGHT_WAIT_POLL_MS = 50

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
 * 据扩展 STATUS_PROBE 真实 userId 判定：同账号成功 / 异账号冲突 / 其余失败。
 * 禁止只看本页 session 猜测；旧回包无 userId → signed_out → failed。
 */
async function decideConnectFromExtensionProbe(
  extensionId: string
): Promise<ExtensionConnectStatus> {
  const session = await getSession()
  if (!session?.access_token || !session.user?.id) {
    clearExtensionConnectParams()
    return 'no_session'
  }

  let probed = await probeExtensionAuthStatus(extensionId, session.user.id)
  if (probed.kind === 'unreachable') {
    console.warn('[ExtensionConnect] busy 后首次 probe unreachable，400ms 重试')
    await new Promise<void>(resolve => {
      globalThis.setTimeout(resolve, 400)
    })
    probed = await probeExtensionAuthStatus(extensionId, session.user.id)
  }

  if (probed.kind === 'same_account') {
    console.warn('[ExtensionConnect] 后到 Tab：扩展已是同一账号，视为接通成功')
    clearExtensionConnectParams()
    return 'ok'
  }
  if (probed.kind === 'other_account') {
    console.warn('[ExtensionConnect] 后到 Tab：扩展已是其它账号', {
      extensionUserId: probed.userId,
      websiteUserId: session.user.id
    })
    clearExtensionConnectParams()
    return 'account_mismatch'
  }

  console.warn('[ExtensionConnect] 后到 Tab：probe 非同账号，保持失败', {
    kind: probed.kind
  })
  clearExtensionConnectParams()
  return 'failed'
}

/**
 * 锁 busy 后：等先到放锁（不抢 register），再 STATUS_PROBE。
 * 注册路径仍用 ifAvailable；此处仅等待 + 只读判定。
 */
async function resolveBusyAfterPeerConnect(extensionId: string): Promise<ExtensionConnectStatus> {
  const locks = typeof navigator !== 'undefined' ? navigator.locks : undefined
  if (locks && typeof locks.request === 'function') {
    // 无 ifAvailable：排队等先到放锁，再只读 probe（不进入 register）
    return locks.request(EXTENSION_CONNECT_LOCK_NAME, { mode: 'exclusive' }, async () => {
      return decideConnectFromExtensionProbe(extensionId)
    })
  }

  // 单 Tab 回退：等 in-flight 结束再 probe
  while (connectInFlight) {
    await new Promise<void>(resolve => {
      globalThis.setTimeout(resolve, IN_FLIGHT_WAIT_POLL_MS)
    })
  }
  return decideConnectFromExtensionProbe(extensionId)
}

/**
 * 执行一次 Connect（不踢官网会话；取消挤掉只清 pending）。
 * @param extensionId chrome.runtime.id
 */
export async function runExtensionConnectFromWebsite(
  extensionId: string
): Promise<ExtensionConnectStatus> {
  const trimmed = extensionId.trim()
  if (!trimmed) {
    return 'failed'
  }

  const connectNonce =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `connect-${Date.now()}-${Math.random().toString(36).slice(2)}`

  try {
    const outcome = await runWithConnectMutex(async (): Promise<ExtensionConnectStatus> => {
      primeExtensionConnectPending(trimmed)

      const session = await getSession()
      if (!session?.access_token || !session.user?.id) {
        clearExtensionConnectParams()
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
        return 'account_mismatch'
      }

      if (result.status !== 'ok') {
        clearExtensionConnectParams()
        if (result.status === 'failed' && result.error === 'device_token_rejected') {
          return 'device_token_rejected'
        }
        return 'failed'
      }

      return 'ok'
    })

    if (outcome === 'busy') {
      return resolveBusyAfterPeerConnect(trimmed)
    }
    return outcome
  } catch (error) {
    console.warn('[ExtensionConnect] 接通异常，清 pending', error)
    clearExtensionConnectParams()
    return 'failed'
  }
}
