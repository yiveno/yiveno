/**
 * 探针通信 chrome.storage.local 键（仅 SW 读写令牌；页侧不得读令牌）。
 */

/** 聚合器持久态 */
export const PROBE_AGGREGATOR_STORAGE_KEY = 'yiveno.dev.metricProbe.aggregator.v1'

/** 上报暂存队列 */
export const PROBE_REPORT_QUEUE_STORAGE_KEY = 'yiveno.dev.metricProbe.reportQueue.v1'

/**
 * 写令牌袋。仅 SW 读取；禁止写入构建产物、禁止打日志。
 * 形状：`{ writeToken: string }`；清除则 remove 键。
 */
export const PROBE_WRITE_TOKEN_STORAGE_KEY = 'yiveno.dev.metricProbe.writeToken.v1'

/** 上报器退避态 */
export const PROBE_REPORTER_BACKOFF_STORAGE_KEY = 'yiveno.dev.metricProbe.reporterBackoff.v1'

/** 上次 flush 诚实状态（队列深度 / 成败归因） */
export const PROBE_FLUSH_STATUS_STORAGE_KEY = 'yiveno.dev.metricProbe.flushStatus.v1'

/** 中继 URL（DEV 硬编码；生产 stub 无此字面） */
export const PROBE_RELAY_URL = 'https://yiveno-probe-relay.cqw547847.workers.dev/probe'

/** alarms 名 */
export const PROBE_FLUSH_ALARM_NAME = 'yiveno.dev.metricProbe.flush'

/** 链路失败率滚动窗态（SW 单写者） */
export const LINK_FAILURE_RATE_STORAGE_KEY = 'yiveno.dev.metricProbe.linkFailureRate.v1'

/** 扩展 SW 启动时刻（content-channel context_invalidated 60s 宽限） */
export const PROBE_EXTENSION_BOOT_AT_KEY = 'yiveno.dev.metricProbe.extensionBootAt.v1'
