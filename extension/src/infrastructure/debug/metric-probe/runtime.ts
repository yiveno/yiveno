/**
 * SW 运行时：挂 alarms + error 指纹探针 + 暴露摄入。
 * 生产由 vite alias 指到 stub（本模块含 error-fingerprint 静态 import，禁止 SW 动态 import）。
 */

import { installBridgeCorroborationProbe } from '@/infrastructure/debug/bridge-corroboration/install'
import { installErrorFingerprintProbe } from '@/infrastructure/debug/error-fingerprint/install-error-fingerprint-probe'
import { checkSyncBacklogProbeFromSw } from '@/infrastructure/debug/link-failure-rate/check-backlog-sw'
import { installLinkFailureRateProbe } from '@/infrastructure/debug/link-failure-rate/install'
import {
  ensureProbePeriodicFlushAlarm,
  isProbeFlushAlarmName
} from '@/infrastructure/debug/metric-probe/flush-alarm'
import { handleProbeFlushTick } from '@/infrastructure/debug/metric-probe/ingest'

let registered = false

/** 注册 flush / 周期窗末闹钟 + error/warn 指纹探针 + 链路失败率 */
export function registerMetricProbeRuntime(): void {
  if (!import.meta.env.DEV) {
    return
  }
  if (registered) {
    return
  }
  registered = true

  // 指纹探针：logger / 全局捕获 / 存储写失败 → 共享聚合双 sink
  installErrorFingerprintProbe({ hostScope: 'Background' })
  // 链路失败率：滚动窗 → 同双 sink
  installLinkFailureRateProbe()
  // bridge 佐证：本机判定 + 聚合计数 → 同双 sink
  installBridgeCorroborationProbe()

  chrome.alarms.onAlarm.addListener(alarm => {
    if (!isProbeFlushAlarmName(alarm.name)) {
      return
    }
    void handleProbeFlushTick()
    void checkSyncBacklogProbeFromSw()
  })

  void ensureProbePeriodicFlushAlarm()
}
