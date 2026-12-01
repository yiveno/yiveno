import { describe, expect, it } from 'vitest'

import type { BehaviorHistoryImportState } from '@/core/behavior/behavior-history-import-state'
import { resolveBehaviorHistoryStatusView } from '@/pages/settings/behavior-history-status-copy'

function state(
  partial: Partial<BehaviorHistoryImportState> & Pick<BehaviorHistoryImportState, 'status'>
): BehaviorHistoryImportState {
  return {
    importedCount: 0,
    skippedCount: 0,
    startedAt: '2026-12-01T00:00:00.000Z',
    ...partial
  }
}

describe('resolveBehaviorHistoryStatusView', () => {
  it('off：关且无数据', () => {
    expect(
      resolveBehaviorHistoryStatusView({
        enabled: false,
        intent: false,
        permissionGranted: false,
        statsCount: 0,
        state: null,
        busy: false
      }).kind
    ).toBe('off')
  })

  it('off_with_data：关但有统计行', () => {
    expect(
      resolveBehaviorHistoryStatusView({
        enabled: false,
        intent: false,
        permissionGranted: true,
        statsCount: 12,
        state: null,
        busy: false
      })
    ).toEqual({ kind: 'off_with_data', count: 12 })
  })

  it('permission_missing：意图开但权限没了', () => {
    expect(
      resolveBehaviorHistoryStatusView({
        enabled: false,
        intent: true,
        permissionGranted: false,
        statsCount: 3,
        state: null,
        busy: false
      }).kind
    ).toBe('permission_missing')
  })

  it('working：busy 或 running', () => {
    expect(
      resolveBehaviorHistoryStatusView({
        enabled: true,
        intent: true,
        permissionGranted: true,
        statsCount: 5,
        state: null,
        busy: true
      }).kind
    ).toBe('working')
    expect(
      resolveBehaviorHistoryStatusView({
        enabled: true,
        intent: true,
        permissionGranted: true,
        statsCount: 5,
        state: state({ status: 'running', scannedCount: 40 }),
        busy: false
      })
    ).toEqual({ kind: 'working', count: 40 })
  })

  it('on：有效开启', () => {
    expect(
      resolveBehaviorHistoryStatusView({
        enabled: true,
        intent: true,
        permissionGranted: true,
        statsCount: 9,
        state: state({ status: 'completed', completedAt: '2026-12-01T01:00:00.000Z' }),
        busy: false
      })
    ).toEqual({ kind: 'on', count: 9 })
  })

  it('denied：权限拒绝失败态', () => {
    expect(
      resolveBehaviorHistoryStatusView({
        enabled: false,
        intent: false,
        permissionGranted: false,
        statsCount: 0,
        state: state({
          status: 'failed',
          errorCode: 'BEHAVIOR_IMPORT_PERMISSION_DENIED',
          completedAt: '2026-12-01T01:00:00.000Z'
        }),
        busy: false
      }).kind
    ).toBe('denied')
  })

  it('failed：其它失败码', () => {
    expect(
      resolveBehaviorHistoryStatusView({
        enabled: false,
        intent: true,
        permissionGranted: true,
        statsCount: 0,
        state: state({
          status: 'failed',
          errorCode: 'BEHAVIOR_IMPORT_READ_FAILED',
          completedAt: '2026-12-01T01:00:00.000Z'
        }),
        busy: false
      }).kind
    ).toBe('failed')
  })

  it('denied 优先于 off_with_data', () => {
    expect(
      resolveBehaviorHistoryStatusView({
        enabled: false,
        intent: false,
        permissionGranted: false,
        statsCount: 8,
        state: state({
          status: 'failed',
          errorCode: 'BEHAVIOR_IMPORT_PERMISSION_DENIED',
          completedAt: '2026-12-01T01:00:00.000Z'
        }),
        busy: false
      }).kind
    ).toBe('denied')
  })

  it('working 优先于 on', () => {
    expect(
      resolveBehaviorHistoryStatusView({
        enabled: true,
        intent: true,
        permissionGranted: true,
        statsCount: 20,
        state: state({ status: 'running', scannedCount: 1 }),
        busy: false
      }).kind
    ).toBe('working')
  })
})
