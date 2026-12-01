import type { BehaviorHistoryImportState } from '@/core/behavior/behavior-history-import-state'

/** Settings 浏览习惯状态行 kind（闭集）。 */
export type BehaviorHistoryStatusKind =
  'off' | 'off_with_data' | 'permission_missing' | 'working' | 'on' | 'denied' | 'failed'

export type BehaviorHistoryStatusView = {
  kind: BehaviorHistoryStatusKind
  /** off_with_data / on 用真实行数；working 用 scannedCount */
  count: number
}

/**
 * 浏览习惯开关 → Settings 状态行 view。
 * 优先级：working → denied → failed → on → permission_missing → off_with_data → off。
 */
export function resolveBehaviorHistoryStatusView(input: {
  enabled: boolean
  intent: boolean
  permissionGranted: boolean
  statsCount: number
  state: BehaviorHistoryImportState | null
  busy: boolean
}): BehaviorHistoryStatusView {
  const { enabled, intent, permissionGranted, statsCount, state, busy } = input

  if (busy || state?.status === 'running') {
    return { kind: 'working', count: state?.scannedCount ?? 0 }
  }
  if (state?.status === 'failed' && state.errorCode === 'BEHAVIOR_IMPORT_PERMISSION_DENIED') {
    return { kind: 'denied', count: statsCount }
  }
  if (state?.status === 'failed') {
    return { kind: 'failed', count: statsCount }
  }
  if (enabled) {
    return { kind: 'on', count: statsCount }
  }
  if (!enabled && intent && !permissionGranted) {
    return { kind: 'permission_missing', count: statsCount }
  }
  if (!enabled && statsCount > 0) {
    return { kind: 'off_with_data', count: statsCount }
  }
  return { kind: 'off', count: 0 }
}
