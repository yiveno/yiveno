/**
 * 指纹样本送出：一律 sendMessage → SW 单写者摄入（页 / content / offscreen / SW 自送）。
 * 禁止本模块静态 import ingest，以免 content 包拖入聚合器。
 */

import { isMetricProbeInternalScope } from '@/dev/metric-probe/reentrancy'
import type { ProbeRawSample } from '@/dev/metric-probe/types'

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
    void chrome.runtime.sendMessage({
      scope: 'background',
      type: 'DEV_PROBE_SAMPLE',
      payload: withPage
    })
  } catch {
    // 扩展重载等：吞掉
  }
}
