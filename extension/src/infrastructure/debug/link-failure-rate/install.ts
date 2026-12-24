/**
 * DEV-only：登记链路失败率 hook + 记录扩展 boot 时刻（content-channel 宽限）。
 */

import { handleLinkFailureRateOutcome } from '@/infrastructure/debug/link-failure-rate/record-outcome'
import { setLinkFailureRateHook } from '@/infrastructure/dev-hooks/link-failure-rate-hook'
import { PROBE_EXTENSION_BOOT_AT_KEY } from '@/infrastructure/debug/metric-probe/storage-keys'
import { isMetricProbeInternalScope } from '@/infrastructure/debug/metric-probe/reentrancy'

let installed = false

/** 幂等安装。非 DEV no-op。 */
export function installLinkFailureRateProbe(): void {
  if (!import.meta.env.DEV) {
    return
  }
  if (installed) {
    return
  }
  installed = true

  setLinkFailureRateHook(input => {
    if (isMetricProbeInternalScope()) {
      return
    }
    void handleLinkFailureRateOutcome(input)
  })

  // 宽限时钟：SW 启动时刻（content context_invalidated 60s 内归预期）
  try {
    void chrome.storage.local.set({ [PROBE_EXTENSION_BOOT_AT_KEY]: Date.now() })
  } catch {
    // ignore
  }
}
