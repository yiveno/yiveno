/**
 * Background 消息入口：scope 校验 → 查 MESSAGE_MAP → Zod → handler。
 */
import type {
  BackgroundMessage,
  BackgroundMessageResponse
} from '@/core/messaging/background-messages'
import { isBackgroundScopedMessage } from '@/core/messaging/background-messages'
import { ensureBackgroundBootstrapped } from '@/background/bootstrap-ready'
import { getMessageMapEntry } from '@/background/message-map'
import { flowFail, flowOk, flowStart } from '@/infrastructure/logging/flow-log'
import { logger } from '@/infrastructure/logging/logger'

/**
 * 将 sender.tab 的 tabId/windowId 并入 CAPTURE payload（payload 已有则保留）。
 * 划词浮层发消息时 content script 通常无 windowId；SW 侧从 sender 补全。
 */
function mergeCapturePreviewTabContext(
  payload: unknown,
  sender?: chrome.runtime.MessageSender
): unknown {
  if (payload === null || typeof payload !== 'object' || Array.isArray(payload)) {
    return payload
  }
  const base = payload as Record<string, unknown>
  const tabId =
    typeof base.tabId === 'number'
      ? base.tabId
      : typeof sender?.tab?.id === 'number'
        ? sender.tab.id
        : undefined
  const windowId =
    typeof base.windowId === 'number'
      ? base.windowId
      : typeof sender?.tab?.windowId === 'number'
        ? sender.tab.windowId
        : undefined
  if (tabId === undefined && windowId === undefined) {
    return payload
  }
  return {
    ...base,
    ...(tabId !== undefined ? { tabId } : {}),
    ...(windowId !== undefined ? { windowId } : {})
  }
}

function preparePayload(
  type: string,
  rawPayload: unknown,
  sender?: chrome.runtime.MessageSender
): unknown {
  if (type === 'CAPTURE_TEXT_EXCERPT' || type === 'CAPTURE_REGION_PREVIEW') {
    return mergeCapturePreviewTabContext(rawPayload, sender)
  }
  return rawPayload
}

async function dispatchBackgroundMessage(
  message: BackgroundMessage,
  sender?: chrome.runtime.MessageSender
): Promise<BackgroundMessageResponse> {
  const entry = getMessageMapEntry(message.type)
  if (!entry) {
    logger.warn('Msg', '未知消息类型', {
      type: (message as { type: string }).type
    })
    return {
      ok: false,
      errorCode: 'UNKNOWN_MESSAGE_TYPE',
      error: `未知消息类型: ${(message as { type: string }).type}`
    }
  }

  if (entry.skipBootstrap !== true) {
    await ensureBackgroundBootstrapped()
  }

  const rawPayload = 'payload' in message ? (message as { payload?: unknown }).payload : undefined
  const prepared = preparePayload(message.type, rawPayload, sender)
  const payload = entry.requestSchema.parse(prepared)
  return entry.handler(payload, {
    ...(sender !== undefined ? { sender } : {})
  })
}

/**
 * 处理 scope=background 的扩展消息（Side Panel / Settings 等）。
 * 异步 handler 需返回 true 以保持 sendResponse 通道。
 */
export function handleBackgroundMessage(
  message: unknown,
  sendResponse: (response: BackgroundMessageResponse) => void,
  sender?: chrome.runtime.MessageSender
): boolean {
  if (!isBackgroundScopedMessage(message)) {
    return false
  }

  const typed = message as BackgroundMessage
  // 冷启动 / 书签导入状态轮询高频成功读不打 Msg start/ok，失败仍 flowFail
  const quietStatusPoll =
    typed.type === 'GET_COLD_START_STATUS' || typed.type === 'GET_CHROME_BOOKMARK_IMPORT_STATUS'
  const startedAt = quietStatusPoll
    ? Date.now()
    : flowStart('Msg', 'background 消息', { type: typed.type })

  void dispatchBackgroundMessage(typed, sender)
    .then(response => {
      if (!quietStatusPoll) {
        const ok = 'ok' in response ? response.ok : undefined
        flowOk('Msg', 'background 消息', startedAt, {
          type: typed.type,
          ok,
          ...(!ok && 'errorCode' in response ? { errorCode: response.errorCode } : {})
        })
      }
      sendResponse(response)
    })
    .catch(error => {
      flowFail('Msg', 'background 消息', startedAt, error, { type: typed.type })
      sendResponse({
        ok: false,
        errorCode: 'MESSAGE_HANDLER_FAILED',
        ...(error instanceof Error ? { error: error.message } : {})
      })
    })

  return true
}
