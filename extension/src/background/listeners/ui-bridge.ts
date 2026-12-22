/**
 * 同浏览器官网 ↔ 扩展 UI Port 桥（ADR-019）。
 * 可见性：只写 storage / 广播；Panel DOM 由页面可见时自行读。
 */

import { DEVICE_SESSION_STORAGE_KEY } from '@/core/identity/device-session'
import { isExternallyConnectableOrigin } from '@/core/extension/externally-connectable-origins'
import {
  UI_BRIDGE_PORT_NAME,
  UiBridgeEnvelopeSchema,
  wrapUiBridgeMessage,
  type UiBridgeEnvelope,
  type UiBridgeInnerMessage
} from '@/core/identity/ui-bridge-messages'
import {
  captureAccountSessionContext,
  shouldDiscardStaleEpochWrite,
  shouldDiscardStaleSessionWrite
} from '@/infrastructure/auth/session-epoch-guard'
import { resolveTurnstileTokenFromUiBridge } from '@/infrastructure/auth/turnstile-token-provider'
import { writeWebsiteAuthUiState } from '@/infrastructure/auth/website-auth-ui-storage'
import {
  getDeviceSession,
  setDeviceSession
} from '@/infrastructure/identity/device-session-service'
import { logger } from '@/infrastructure/logging/logger'

const ports = new Set<chrome.runtime.Port>()
let listenerRegistered = false
let storageWatchRegistered = false

function postEnvelope(port: chrome.runtime.Port, msg: UiBridgeInnerMessage): void {
  try {
    port.postMessage(wrapUiBridgeMessage(msg))
  } catch (error) {
    logger.warn('Auth', 'UI 桥 postMessage 失败', error)
  }
}

function broadcast(msg: UiBridgeInnerMessage): void {
  for (const port of ports) {
    postEnvelope(port, msg)
  }
}

/**
 * 广播用登录态：以 device session 为准（ADR-019 / device handoff）。
 * 有 device session → signedIn；无会话 → signedOut。
 * 残留匿名由启动 clearLegacy（Worker 403）清掉，不在此读匿名字段。
 */
async function buildExtensionAuthChangedMessage(): Promise<UiBridgeInnerMessage> {
  const deviceSession = await getDeviceSession()
  if (deviceSession) {
    return {
      type: 'extension_auth_changed',
      payload: {
        signedIn: true,
        userId: deviceSession.userId,
        ...(deviceSession.displayName?.trim()
          ? { displayName: deviceSession.displayName.trim() }
          : {}),
        ...(deviceSession.avatarUrl?.trim() ? { avatarUrl: deviceSession.avatarUrl.trim() } : {})
      }
    }
  }

  return { type: 'extension_auth_changed', payload: { signedIn: false } }
}

async function applyWebsiteAuthChanged(payload: {
  signedIn: boolean
  userId?: string | undefined
}): Promise<void> {
  // 登出也写行（signedIn:false），避免删键后 Side Panel 每次回落 probe
  await writeWebsiteAuthUiState({
    signedIn: payload.signedIn,
    ...(payload.signedIn && payload.userId ? { userId: payload.userId } : {}),
    at: Date.now()
  })
  logger.info('Auth', 'UI 桥：官网登录态', {
    signedIn: payload.signedIn,
    hasUserId: Boolean(payload.userId)
  })
}

async function applyWebsiteProfileChanged(payload: {
  userId: string
  displayName?: string | undefined
  avatarUrl?: string | undefined
}): Promise<void> {
  const sessionCtx = await captureAccountSessionContext()
  const device = await getDeviceSession()
  if (!device || device.userId !== payload.userId) {
    logger.info('Auth', 'UI 桥：资料变更与扩展账号不一致，忽略', {
      payloadUserId: payload.userId,
      localUserId: device?.userId ?? null
    })
    return
  }
  if (await shouldDiscardStaleSessionWrite('ui_bridge_profile', sessionCtx)) {
    return
  }
  // 间隙换号 / 退登：重读并核对 userId
  const latest = await getDeviceSession()
  if (!latest || latest.userId !== payload.userId || latest.userId !== sessionCtx.accountId) {
    logger.info('Auth', 'UI 桥：写前会话已变，丢弃资料变更', {
      payloadUserId: payload.userId,
      localUserId: latest?.userId ?? null,
      capturedAccountId: sessionCtx.accountId
    })
    return
  }
  // 紧邻写操作：同步 epoch 校验（避免 await 间隙换号）
  if (shouldDiscardStaleEpochWrite('ui_bridge_profile_pre_write', sessionCtx.epoch)) {
    return
  }
  await setDeviceSession({
    ...latest,
    ...(payload.displayName !== undefined ? { displayName: payload.displayName } : {}),
    ...(payload.avatarUrl !== undefined ? { avatarUrl: payload.avatarUrl } : {})
  })
  logger.info('Auth', 'UI 桥：已更新扩展展示资料', {
    userId: payload.userId,
    hasDisplayName: Boolean(payload.displayName),
    hasAvatarUrl: Boolean(payload.avatarUrl)
  })
}

/** Connect 等待：官网 ack / 终态（AUTH_CONNECT_WEBSITE）。 */
type ConnectWaiter = {
  acked: boolean
  onAck: () => void
  onResult: (status: string) => void
}

let connectWaiter: ConnectWaiter | null = null

/** 注册本次 Connect 等待（单飞）。 */
export function beginUiBridgeConnectWait(handlers: {
  onAck: () => void
  onResult: (status: string) => void
}): void {
  connectWaiter = {
    acked: false,
    onAck: handlers.onAck,
    onResult: handlers.onResult
  }
}

/** 清除 Connect 等待。 */
export function clearUiBridgeConnectWait(): void {
  connectWaiter = null
}

/** 当前是否有官网 Port（零导航前提）。 */
export function getUiBridgePortCount(): number {
  return ports.size
}

/**
 * 向官网 Port 请求 Connect。
 * 多 Port 时只单播给最近接入的一个（去重），避免多 Tab 并发 device-register 互删票；
 * 官网侧另有 navigator.locks 互斥兜底。
 */
export function broadcastRequestExtensionConnect(extensionId: string): number {
  const msg: UiBridgeInnerMessage = {
    type: 'request_extension_connect',
    payload: { extensionId }
  }
  if (ports.size === 0) {
    return 0
  }
  // ports 为 Set：取迭代末项视为最近接入
  let target: chrome.runtime.Port | null = null
  for (const port of ports) {
    target = port
  }
  if (!target) {
    return 0
  }
  postEnvelope(target, msg)
  return 1
}

async function handleInnerMessage(msg: UiBridgeInnerMessage): Promise<void> {
  switch (msg.type) {
    case 'bridge_hello':
      return
    case 'website_auth_changed':
      await applyWebsiteAuthChanged(msg.payload)
      return
    case 'website_profile_changed':
      await applyWebsiteProfileChanged(msg.payload)
      return
    case 'extension_auth_changed':
      // 扩展不消费自己发出的镜像
      return
    case 'request_extension_connect':
      // 扩展自己发出的请求，忽略
      return
    case 'website_connect_ack':
      if (connectWaiter && !connectWaiter.acked) {
        connectWaiter.acked = true
        connectWaiter.onAck()
      }
      return
    case 'website_connect_result':
      if (connectWaiter) {
        const waiter = connectWaiter
        connectWaiter = null
        waiter.onResult(msg.payload.status)
      }
      return
    case 'website_turnstile_token': {
      const consumed = resolveTurnstileTokenFromUiBridge(msg.payload.token)
      logger.info('Auth', 'UI 桥：收到 Turnstile token', {
        consumed,
        tokenLength: msg.payload.token.length
      })
      return
    }
    default: {
      const _exhaustive: never = msg
      void _exhaustive
    }
  }
}

function handlePortMessage(raw: unknown): void {
  const parsed = UiBridgeEnvelopeSchema.safeParse(raw)
  if (!parsed.success) {
    logger.warn('Auth', 'UI 桥信封无效', { issues: parsed.error.issues.length })
    return
  }
  void handleInnerMessage(parsed.data.msg)
}

async function onPortConnected(port: chrome.runtime.Port): Promise<void> {
  if (port.name !== UI_BRIDGE_PORT_NAME) {
    try {
      port.disconnect()
    } catch {
      // ignore
    }
    return
  }
  const senderUrl = port.sender?.url
  if (!isExternallyConnectableOrigin(senderUrl)) {
    logger.warn('Auth', 'UI 桥拒绝非官网 Port', { url: senderUrl ?? null })
    try {
      port.disconnect()
    } catch {
      // ignore
    }
    return
  }

  ports.add(port)
  port.onMessage.addListener(handlePortMessage)
  port.onDisconnect.addListener(() => {
    // 消费 bfcache / 页关闭等导致的 lastError，避免 Unchecked runtime.lastError 红点
    void chrome.runtime.lastError
    ports.delete(port)
  })

  postEnvelope(port, { type: 'bridge_hello', payload: { role: 'extension' } })
  postEnvelope(port, await buildExtensionAuthChangedMessage())
  logger.info('Auth', 'UI 桥 Port 已连接', { ports: ports.size })
}

function registerStorageBroadcast(): void {
  if (storageWatchRegistered) {
    return
  }
  storageWatchRegistered = true
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local') {
      return
    }
    if (!(DEVICE_SESSION_STORAGE_KEY in changes)) {
      return
    }
    void buildExtensionAuthChangedMessage().then(msg => {
      broadcast(msg)
    })
  })
}

/** 注册 onConnectExternal（幂等）。 */
export function registerUiBridgeListener(): void {
  if (listenerRegistered) {
    return
  }
  listenerRegistered = true
  registerStorageBroadcast()
  chrome.runtime.onConnectExternal.addListener(port => {
    void onPortConnected(port)
  })
}

/** 测试用。 */
export function resetUiBridgeListenerForTests(): void {
  listenerRegistered = false
  storageWatchRegistered = false
  ports.clear()
  connectWaiter = null
}

/** 测试 / 诊断：当前 Port 数。 */
export function getUiBridgePortCountForTests(): number {
  return ports.size
}

/** 测试：直接处理信封。 */
export async function applyUiBridgeEnvelopeForTests(envelope: UiBridgeEnvelope): Promise<void> {
  const parsed = UiBridgeEnvelopeSchema.parse(envelope)
  await handleInnerMessage(parsed.msg)
}
