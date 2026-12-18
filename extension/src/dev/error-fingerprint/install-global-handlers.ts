/**
 * 全局 error / unhandledrejection 捕获（SW / 扩展页 / offscreen）。
 * content script 用另一入口：只 sendMessage 原始样本。
 */

import { buildErrorFingerprintSample } from '@/dev/error-fingerprint/build-sample'
import { emitErrorFingerprintSample } from '@/dev/error-fingerprint/emit-sample'
import { isMetricProbeInternalScope } from '@/dev/metric-probe/reentrancy'

let installed = false

function emitFromGlobal(level: 'error', scope: string, message: string, error: unknown): void {
  if (isMetricProbeInternalScope()) {
    return
  }
  const sample = buildErrorFingerprintSample({
    level,
    scope,
    message,
    data: error,
    errorOverride: error instanceof Error ? error : undefined
  })
  emitErrorFingerprintSample(sample)
}

/**
 * 挂 window / self 的 error 与 unhandledrejection。
 * 幂等；非 DEV no-op。
 */
export function installErrorFingerprintGlobalHandlers(hostScope: string): void {
  if (!import.meta.env.DEV) {
    return
  }
  if (installed) {
    return
  }
  installed = true

  const root = globalThis as typeof globalThis & {
    addEventListener?: (type: string, listener: (ev: Event) => void) => void
  }

  if (typeof root.addEventListener !== 'function') {
    return
  }

  root.addEventListener('error', (ev: Event) => {
    const errorEvent = ev as ErrorEvent
    const err = errorEvent.error instanceof Error ? errorEvent.error : new Error('global_error')
    // 不把 errorEvent.message 当匹配原文上报；模板/未知路径均不带动态 message
    emitFromGlobal('error', hostScope, 'global_error', err)
  })

  root.addEventListener('unhandledrejection', (ev: Event) => {
    const rejection = ev as PromiseRejectionEvent
    const reason = rejection.reason
    const err = reason instanceof Error ? reason : new Error('unhandledrejection')
    emitFromGlobal('error', hostScope, 'unhandledrejection', err)
  })
}

/** 测试用：仅重置幂等标记（无法卸 DOM 监听）。 */
export function resetErrorFingerprintGlobalHandlersForTests(): void {
  installed = false
}
