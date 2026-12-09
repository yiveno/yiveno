/**
 * 划词「用这段来找」点击埋点 handler：content 只发消息，SW 写 telemetry。
 */

import {
  parseSelectionFindClickedPayload,
  type MemoryBackgroundResponse,
  type SelectionFindClickedResponse
} from '@/core/messaging/memory-messages'
import { recordSelectionFindClicked } from '@/infrastructure/analytics/selection-find-telemetry'

function toErrorResponse(error: unknown): MemoryBackgroundResponse {
  return {
    ok: false,
    errorCode: 'MEMORY_OPERATION_FAILED',
    error: error instanceof Error ? error.message : String(error)
  }
}

/** content 划词 find 点击后上报；payload 仅含 source。 */
export function handleSelectionFindClicked(
  payload: unknown
): SelectionFindClickedResponse | MemoryBackgroundResponse {
  try {
    const input = parseSelectionFindClickedPayload(payload)
    recordSelectionFindClicked({ source: input.source })
    return { ok: true }
  } catch (error) {
    return toErrorResponse(error)
  }
}
