/**
 * 同浏览器官网 ↔ 扩展 UI Port 桥（ADR-019 子集）。
 * 仅握手 + Turnstile 试用令牌；常驻登录态 / Connect 已拆除。
 */

import { isExternallyConnectableOrigin } from '@/core/extension/externally-connectable-origins'
import {
  UI_BRIDGE_PORT_NAME,
  UiBridgeEnvelopeSchema,
  wrapUiBridgeMessage,
  type UiBridgeEnvelope,
  type UiBridgeInnerMessage
} from '@/core/identity/ui-bridge-messages'
import { resolveTurnstileTokenFromUiBridge } from '@/infrastructure/auth/turnstile-token-provider'
import { logger } from '@/infrastructure/logging/logger'

const ports = new Set<chrome.runtime.Port>()
let listenerRegistered = false

function postEnvelope(port: chrome.runtime.Port, msg: UiBridgeInnerMessage): void {
  try {
    port.postMessage(wrapUiBridgeMessage(msg))
  } catch (error) {
    logger.warn('Auth', 'UI 桥 postMessage 失败', error)
  }
}

async function handleInnerMessage(msg: UiBridgeInnerMessage): Promise<void> {
  switch (msg.type) {
    case 'bridge_hello':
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
  logger.info('Auth', 'UI 桥 Port 已连接', { ports: ports.size })
}

/** 注册 onConnectExternal（幂等）。 */
export function registerUiBridgeListener(): void {
  if (listenerRegistered) {
    return
  }
  listenerRegistered = true
  chrome.runtime.onConnectExternal.addListener(port => {
    void onPortConnected(port)
  })
}

/** 测试用。 */
export function resetUiBridgeListenerForTests(): void {
  listenerRegistered = false
  ports.clear()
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
