/**
 * DEV 探针挂钩：bridge 佐证聚合计数（由 bridge-corroboration install 注册）。
 * 生产 import.meta.env.DEV=false → 调用方 DCE；禁止上报词集 / clue / 标题 / URL / note / 账号。
 */

import type { BridgeCorroborationAggregateCounts } from '@/core/recall/bridge-corroboration-obs'

export type BridgeCorroborationProbeHook = (counts: BridgeCorroborationAggregateCounts) => void

let hook: BridgeCorroborationProbeHook | null = null

export function setBridgeCorroborationProbeHook(next: BridgeCorroborationProbeHook | null): void {
  hook = next
}

/** DEV-only 触发；非 DEV / 无 hook 静默 */
export function invokeBridgeCorroborationProbeHook(
  counts: BridgeCorroborationAggregateCounts
): void {
  if (!import.meta.env.DEV) {
    return
  }
  if (!hook) {
    return
  }
  try {
    hook(counts)
  } catch {
    // 吞掉，防探针拖垮业务
  }
}
