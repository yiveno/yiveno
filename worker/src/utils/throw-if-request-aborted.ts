/**
 * IncomingRequest.signal 已 abort → 抛 AiProviderError，调用方不得再 commit 配额。
 */

import { AiProviderError } from '../services/ai/ai-provider-error'

/** 客户端断开 / 上游取消：在 peek 后、provider 后、commit 前调用。 */
export function throwIfRequestAborted(signal: AbortSignal | undefined, causeMessage: string): void {
  if (signal?.aborted) {
    throw new AiProviderError({
      kind: 'timeout',
      providerId: 'request',
      causeMessage
    })
  }
}
