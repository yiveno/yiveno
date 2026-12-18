/**
 * SW 运行时：挂 alarms + 暴露摄入。生产由 vite alias 指到 stub。
 */

import {
  ensureProbePeriodicFlushAlarm,
  isProbeFlushAlarmName
} from '@/dev/metric-probe/flush-alarm'
import { handleProbeFlushTick } from '@/dev/metric-probe/ingest'

let registered = false

/** 注册 flush / 周期窗末闹钟 */
export function registerMetricProbeRuntime(): void {
  if (!import.meta.env.DEV) {
    return
  }
  if (registered) {
    return
  }
  if (typeof chrome === 'undefined' || !chrome.alarms) {
    return
  }
  registered = true

  chrome.alarms.onAlarm.addListener(alarm => {
    if (!isProbeFlushAlarmName(alarm.name)) {
      return
    }
    void handleProbeFlushTick()
  })

  void ensureProbePeriodicFlushAlarm()
}
