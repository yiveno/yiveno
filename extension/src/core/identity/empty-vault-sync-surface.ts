/**
 * 空库时仅透出已实证的云同步运行面（Side Panel / Vault 同口径）。
 * 拉取中有可信 raw 计数 → counted；无计数 → unknown（spinner + 文案，禁止百分比折算）。
 * 无数据本身不预设「未开云同步」等成因——回落默认空库文案。
 */

import {
  resolveSyncProgressPresentation,
  resolveSyncStatusView,
  type SyncProgressPresentation,
  type SyncStatusView
} from '@/core/identity/sync-status-view'
import type { SyncRuntime } from '@/core/identity/sync-runtime'

export type EmptyVaultSyncSurfaceKind =
  | 'pulling' // 拉取 / 对齐进行中（runtime 实证）
  | 'failed' // 同步失败（runtime 实证）
  | 'none' // 不覆盖空库默认文案

export type EmptyVaultSyncSurface = {
  kind: EmptyVaultSyncSurfaceKind
  statusView: SyncStatusView
  progress: SyncProgressPresentation
}

/**
 * 空库云同步分流：拉取中 > 失败 > 无覆盖（不猜「未开同步」）。
 * 仅冷启动空库走分流；本会话曾非空后删空 → allowCloudSyncSurface=false，回落默认空态。
 */
export function resolveEmptyVaultSyncSurface(input: {
  vaultEmpty: boolean
  runtimeKnown: boolean
  runtime: SyncRuntime | null
  nowMs: number
  /**
   * 是否允许云拉回分流。缺省 true（冷启动空库）。
   * 本会话内曾有条目后变空 → false，显示正常空状态，不走失败/拉取中面。
   */
  allowCloudSyncSurface?: boolean
}): EmptyVaultSyncSurface {
  const statusView = resolveSyncStatusView({
    runtimeKnown: input.runtimeKnown,
    runtime: input.runtime,
    nowMs: input.nowMs
  })
  const progress = resolveSyncProgressPresentation({
    runtime: input.runtime,
    runningUi: statusView.kind === 'running'
  })

  if (!input.vaultEmpty) {
    return { kind: 'none', statusView, progress }
  }

  if (input.allowCloudSyncSurface === false) {
    return { kind: 'none', statusView, progress }
  }

  if (statusView.kind === 'running') {
    return { kind: 'pulling', statusView, progress }
  }
  if (statusView.kind === 'error') {
    return { kind: 'failed', statusView, progress }
  }
  return { kind: 'none', statusView, progress }
}
