/**
 * DEV-only：登记 bridge 佐证聚合钩子 → 共享双 sink。
 * 生产：runtime.prod-stub 不调用本模块。
 */

import { emitBridgeCorroborationProbeSample } from '@/infrastructure/debug/bridge-corroboration/emit-bridge-corroboration-sample'
import { setBridgeCorroborationProbeHook } from '@/infrastructure/dev-hooks/bridge-corroboration-probe-hook'

let installed = false

/** 幂等安装。非 DEV no-op。 */
export function installBridgeCorroborationProbe(): void {
  if (!import.meta.env.DEV) {
    return
  }
  if (installed) {
    return
  }
  installed = true
  setBridgeCorroborationProbeHook(counts => {
    void emitBridgeCorroborationProbeSample(counts)
  })
}
