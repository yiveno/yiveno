/**
 * 空库时云同步状态优先于「空库欢迎」文案（Side Panel / Vault 同口径）。
 * 拉取中有可信 raw 计数 → counted；无计数 → unknown（spinner + 文案，禁止百分比折算）。
 */

import {
  resolveSyncProgressPresentation,
  resolveSyncStatusView,
  type SyncProgressPresentation,
  type SyncStatusView
} from '@/core/identity/sync-status-view'
import type { SyncRuntime } from '@/core/identity/sync-runtime'

export type EmptyVaultSyncSurfaceKind =
  | 'pulling' // 拉取 / 对齐进行中
  | 'failed' // 同步失败
  | 'signed_in_sync_off' // 已登录未开同步
  | 'none' // 不覆盖空库默认文案

export type EmptyVaultSyncSurface = {
  kind: EmptyVaultSyncSurfaceKind
  statusView: SyncStatusView
  progress: SyncProgressPresentation
}

/**
 * 空库云同步分流：拉取中 > 失败 > 已登录未开同步 > 无覆盖。
 */
export function resolveEmptyVaultSyncSurface(input: {
  vaultEmpty: boolean
  signedIn: boolean
  syncEnabled: boolean
  runtimeKnown: boolean
  runtime: SyncRuntime | null
  nowMs: number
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

  if (statusView.kind === 'running') {
    return { kind: 'pulling', statusView, progress }
  }
  if (statusView.kind === 'error') {
    return { kind: 'failed', statusView, progress }
  }
  if (input.signedIn && !input.syncEnabled) {
    return { kind: 'signed_in_sync_off', statusView, progress }
  }
  return { kind: 'none', statusView, progress }
}
