/**
 * 指纹样本送出：一律 sendMessage → SW 单写者摄入（页 / content / offscreen / SW 自送）。
 * 禁止本模块静态 import ingest，以免 content 包拖入聚合器。
 */

import { isMetricProbeInternalScope } from '@/infrastructure/debug/metric-probe/reentrancy'
import type { ProbeRawSample } from '@/infrastructure/debug/metric-probe/types'
import { logger } from '@/infrastructure/logging/logger'

function resolvePageLabel(): string | undefined {
  try {
    if (typeof location === 'undefined') {
      return undefined
    }
    const path = location.pathname || ''
    const base = path.split('/').pop()
    return base && base.length > 0 ? base : path || undefined
  } catch {
    return undefined
  }
}

/** 送出一条已脱敏样本；内部 scope / 非 DEV 丢弃。 */
export function emitErrorFingerprintSample(sample: ProbeRawSample): void {
  if (!import.meta.env.DEV) {
    return
  }
  if (isMetricProbeInternalScope()) {
    return
  }

  const page = sample.page ?? resolvePageLabel()
  const withPage: ProbeRawSample = {
    ...sample,
    ...(page ? { page } : {})
  }

  try {
    const sent = chrome.runtime.sendMessage({
      scope: 'background',
      type: 'DEV_PROBE_SAMPLE',
      payload: withPage
    }) as void | Promise<unknown>
    // MV3 Promise 路径：须 catch，否则页全局 unhandledrejection 反标探针自身
    if (sent && typeof (sent as Promise<unknown>).then === 'function') {
      void (sent as Promise<unknown>).catch((error: unknown) => {
        const reasonKind =
          typeof DOMException !== 'undefined' && error instanceof DOMException
            ? 'dom_exception'
            : error instanceof Error
              ? 'error'
              : typeof error === 'string'
                ? 'string'
                : error && typeof error === 'object'
                  ? 'object'
                  : 'other'
        logger.warn('DevProbe', 'error-fingerprint 样本送 SW 失败', { reasonKind })
      })
    }
  } catch (error) {
    const reasonKind =
      error instanceof Error
        ? 'error'
        : typeof error === 'string'
          ? 'string'
          : error && typeof error === 'object'
            ? 'object'
            : 'other'
    logger.warn('DevProbe', 'error-fingerprint 样本送 SW 同步失败', { reasonKind })
  }
}
