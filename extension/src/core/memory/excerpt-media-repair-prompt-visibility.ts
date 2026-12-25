/**
 * Vault 存量媒体修复条：何时显示「存本机」vs「云端拉回中」。
 * 不改盘点缺口口径；只根据同步在途 / 云下拉队列是否排空决定展示。
 */

export type ExcerptMediaRepairBarSurface =
  'hidden' | 'manual' | 'cloud_pulling' | 'source_fetching' | 'running' | 'summary'

/**
 * 云端媒体拉回是否仍在途（抑制手动存本机提示）。
 * 排空依据：新鲜 sync running（且盘点仍见缺口）或 due cloud 下拉计数 > 0。
 */
export function isCloudMediaPullInFlight(input: {
  syncRuntimeRunningFresh: boolean
  dueCloudDownloadCount: number
  excerptCount: number
}): boolean {
  if (input.dueCloudDownloadCount > 0) {
    return true
  }
  return input.syncRuntimeRunningFresh && input.excerptCount > 0
}

/**
 * 源站自动抓取是否仍在途（保存 / 重试 / 闹钟续跑；不含一键修复 running 相位）。
 */
export function isSourceMediaFetchInFlight(input: {
  sourceFetchQueueRemaining: number
  dueSourceFetchCount: number
}): boolean {
  return input.sourceFetchQueueRemaining > 0 || input.dueSourceFetchCount > 0
}

/**
 * 修复条可见面：手动修复作业相位优先；否则云拉回 → 源站自动抓取 → 存量手动缺口。
 */
export function resolveExcerptMediaRepairBarSurface(input: {
  repairPhase: 'idle' | 'running' | 'summary'
  excerptCount: number
  cloudMediaPullInFlight: boolean
  sourceMediaFetchInFlight: boolean
}): ExcerptMediaRepairBarSurface {
  if (input.repairPhase === 'running') {
    return 'running'
  }
  if (input.repairPhase === 'summary') {
    return 'summary'
  }
  if (input.cloudMediaPullInFlight) {
    return 'cloud_pulling'
  }
  if (input.sourceMediaFetchInFlight) {
    return 'source_fetching'
  }
  if (input.excerptCount > 0) {
    return 'manual'
  }
  return 'hidden'
}
