/**
 * DEV 探针挂钩：content ↔ SW 通道断开（receiving_end / context_invalidated）。
 */

export type ContentChannelCause = 'receiving_end' | 'context_invalidated'

export type ContentChannelProbeHookInput = {
  cause: ContentChannelCause
}

export type ContentChannelProbeHook = (input: ContentChannelProbeHookInput) => void

let hook: ContentChannelProbeHook | null = null

export function setContentChannelProbeHook(next: ContentChannelProbeHook | null): void {
  hook = next
}

export function invokeContentChannelProbeHook(input: ContentChannelProbeHookInput): void {
  if (!import.meta.env.DEV) {
    return
  }
  if (!hook) {
    return
  }
  try {
    hook(input)
  } catch {
    // 吞掉
  }
}

/** 从 Chrome 消息错误抽出闭集 cause；无法识别则 null */
export function classifyContentChannelCause(error: unknown): ContentChannelCause | null {
  const message =
    error instanceof Error
      ? error.message
      : typeof error === 'string'
        ? error
        : typeof chrome !== 'undefined' && chrome.runtime?.lastError?.message
          ? chrome.runtime.lastError.message
          : ''
  if (message.includes('Receiving end does not exist')) {
    return 'receiving_end'
  }
  if (message.includes('Extension context invalidated')) {
    return 'context_invalidated'
  }
  return null
}
