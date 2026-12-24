/**
 * 云同步积压探针：已开启 + 已登录 + 在线时，pending 最老条目年龄 > 30 分钟 → P2 一条。
 * 外层不得持有 metric-probe scope（同 record-outcome）。
 */

import {
  SYNC_BACKLOG_AGE_MINUTES,
  type LinkFailureRatePersistedState
} from '@/infrastructure/debug/link-failure-rate/types'
import {
  readLinkFailureRateState,
  writeLinkFailureRateState
} from '@/infrastructure/debug/link-failure-rate/storage'
import { getProbeBuildId } from '@/infrastructure/debug/metric-probe/build-id'
import { handleProbeSampleIngest } from '@/infrastructure/debug/metric-probe/ingest'
import { isMetricProbeInternalScope } from '@/infrastructure/debug/metric-probe/reentrancy'
import type { ProbeRawSample } from '@/infrastructure/debug/metric-probe/types'

export type SyncBacklogCheckInput = {
  /** 用户已开同步 */
  syncEnabled: boolean
  /** 已登录（有账号绑定） */
  signedIn: boolean
  /** 浏览器在线 */
  online: boolean
  /** pending 条数 */
  pendingCount: number
  /** 最老 pending 的 updatedAt（ISO）；无 pending 为 null */
  oldestPendingUpdatedAt: string | null
  nowMs?: number
}

export type SyncBacklogEval = {
  shouldEmit: boolean
  ageMinutes: number
  pendingCount: number
  /** 积压已清零 → 应重置 reported */
  clearReported: boolean
}

/**
 * 纯函数：门禁 + 年龄判定 + 同 buildId 去重。
 */
export function evaluateSyncBacklog(
  backlog: LinkFailureRatePersistedState['backlog'],
  buildId: string,
  input: SyncBacklogCheckInput
): SyncBacklogEval {
  const pendingCount = input.pendingCount
  const clearReported = pendingCount <= 0

  if (!input.syncEnabled || !input.signedIn || !input.online) {
    return { shouldEmit: false, ageMinutes: 0, pendingCount, clearReported }
  }
  if (pendingCount <= 0 || !input.oldestPendingUpdatedAt) {
    return { shouldEmit: false, ageMinutes: 0, pendingCount, clearReported: true }
  }

  const nowMs = input.nowMs ?? Date.now()
  const oldestMs = Date.parse(input.oldestPendingUpdatedAt)
  if (!Number.isFinite(oldestMs)) {
    return { shouldEmit: false, ageMinutes: 0, pendingCount, clearReported: false }
  }

  const ageMinutes = Math.floor((nowMs - oldestMs) / 60_000)
  if (ageMinutes < SYNC_BACKLOG_AGE_MINUTES) {
    return { shouldEmit: false, ageMinutes, pendingCount, clearReported: false }
  }

  if (backlog.reportedForBuildId === buildId) {
    return { shouldEmit: false, ageMinutes, pendingCount, clearReported: false }
  }

  return { shouldEmit: true, ageMinutes, pendingCount, clearReported: false }
}

/** SW：检查并可能发出 sync-backlog 样本 */
export async function handleSyncBacklogCheck(input: SyncBacklogCheckInput): Promise<void> {
  if (!import.meta.env.DEV) {
    return
  }
  if (isMetricProbeInternalScope()) {
    return
  }

  const buildId = getProbeBuildId()
  const prev = await readLinkFailureRateState()
  const evaled = evaluateSyncBacklog(prev.backlog, buildId, input)

  let backlog = prev.backlog
  if (evaled.clearReported && backlog.reportedForBuildId != null) {
    backlog = { reportedForBuildId: null }
  }
  if (evaled.shouldEmit) {
    backlog = { reportedForBuildId: buildId }
  }

  if (backlog !== prev.backlog) {
    await writeLinkFailureRateState({ ...prev, backlog })
  }

  if (!evaled.shouldEmit) {
    return
  }

  const sample: ProbeRawSample = {
    probeId: 'sync-backlog',
    value: evaled.ageMinutes,
    linkName: 'sync-push',
    backlogAgeMinutes: evaled.ageMinutes,
    backlogCount: evaled.pendingCount,
    recordedAt: Date.now()
  }
  await handleProbeSampleIngest(sample, { forceImmediateFlush: true })
}
