/**
 * Settings 分区门控与 sync.remote_status TTL。
 */
import { describe, expect, it } from 'vitest'

import {
  isSyncRemoteStatusFresh,
  isSyncRemoteStatusWithinMaxStale,
  sectionNeedsAccountDevices,
  sectionNeedsAuthContext,
  sectionNeedsHostedQuota,
  sectionNeedsSyncLocalCounts,
  sectionNeedsSyncRemoteStatus,
  shouldFetchSyncRemoteStatus,
  SYNC_REMOTE_STATUS_FRESH_MS,
  SYNC_REMOTE_STATUS_MAX_STALE_MS
} from '@/pages/settings/settings-section-load-gate'
import {
  countPlannedRemoteFaces,
  planSettingsSectionDataLoad
} from '@/pages/settings/settings-section-data-plan'
import { resolveSyncRemoteApply } from '@/pages/settings/settings-sync-status-apply'

describe('settings-section-load-gate', () => {
  it('devices 仅 account', () => {
    expect(sectionNeedsAccountDevices('account')).toBe(true)
    expect(sectionNeedsAccountDevices('sync')).toBe(false)
    expect(sectionNeedsAccountDevices('capture')).toBe(false)
    expect(sectionNeedsAccountDevices('plan_usage')).toBe(false)
  })

  it('sync 本机计数：account / plan_usage / sync', () => {
    expect(sectionNeedsSyncLocalCounts('account')).toBe(true)
    expect(sectionNeedsSyncLocalCounts('plan_usage')).toBe(true)
    expect(sectionNeedsSyncLocalCounts('sync')).toBe(true)
    expect(sectionNeedsSyncLocalCounts('capture')).toBe(false)
  })

  it('sync 远端与本机同三栏', () => {
    expect(sectionNeedsSyncRemoteStatus('sync')).toBe(true)
    expect(sectionNeedsSyncRemoteStatus('ai')).toBe(false)
  })

  it('配额：ai + plan_usage', () => {
    expect(sectionNeedsHostedQuota('ai')).toBe(true)
    expect(sectionNeedsHostedQuota('plan_usage')).toBe(true)
    expect(sectionNeedsHostedQuota('account')).toBe(false)
  })

  it('鉴权三栏', () => {
    expect(sectionNeedsAuthContext('account')).toBe(true)
    expect(sectionNeedsAuthContext('capture')).toBe(false)
  })

  it('远端新鲜窗 / maxStale', () => {
    const now = 1_000_000
    expect(isSyncRemoteStatusFresh(now - SYNC_REMOTE_STATUS_FRESH_MS + 1, now)).toBe(true)
    expect(isSyncRemoteStatusFresh(now - SYNC_REMOTE_STATUS_FRESH_MS, now)).toBe(false)
    expect(isSyncRemoteStatusFresh(null, now)).toBe(false)
    expect(isSyncRemoteStatusWithinMaxStale(now - SYNC_REMOTE_STATUS_MAX_STALE_MS + 1, now)).toBe(
      true
    )
    expect(isSyncRemoteStatusWithinMaxStale(now - SYNC_REMOTE_STATUS_MAX_STALE_MS, now)).toBe(false)
  })

  it('隐藏 section 不拉远端；未过期零拉', () => {
    const now = 1_000_000
    expect(
      shouldFetchSyncRemoteStatus({
        section: 'capture',
        remoteFetchedAtMs: null,
        nowMs: now
      })
    ).toBe(false)
    expect(
      shouldFetchSyncRemoteStatus({
        section: 'sync',
        remoteFetchedAtMs: now - 1_000,
        nowMs: now
      })
    ).toBe(false)
    expect(
      shouldFetchSyncRemoteStatus({
        section: 'sync',
        remoteFetchedAtMs: now - SYNC_REMOTE_STATUS_FRESH_MS,
        nowMs: now
      })
    ).toBe(true)
  })
})

describe('settings-section-data-plan 请求预算（mock 面计数）', () => {
  it('隐藏 capture：零远端面（无 force）', () => {
    const plan = planSettingsSectionDataLoad({
      section: 'capture',
      remoteFetchedAtMs: null
    })
    expect(plan.authContext).toBe(false)
    expect(plan.accountDevices).toBe(false)
    expect(plan.syncRemoteStatus).toBe(false)
    expect(plan.hostedQuota).toBe(false)
    expect(countPlannedRemoteFaces(plan)).toBe(0)
  })

  it('当前 section 热快照：sync 远端未过期 → syncRemoteStatus false', () => {
    const now = 5_000_000
    const plan = planSettingsSectionDataLoad({
      section: 'sync',
      remoteFetchedAtMs: now - 30_000,
      nowMs: now
    })
    expect(plan.syncLocalCounts).toBe(true)
    expect(plan.syncRemoteStatus).toBe(false)
    expect(plan.accountDevices).toBe(false)
  })

  it('过期切入 sync：远端面 ≤2（auth + sync.remote；subscription 另计协调核）', () => {
    const plan = planSettingsSectionDataLoad({
      section: 'sync',
      remoteFetchedAtMs: null
    })
    expect(plan.authContext).toBe(true)
    expect(plan.syncRemoteStatus).toBe(true)
    expect(plan.accountDevices).toBe(false)
    expect(plan.hostedQuota).toBe(false)
    // auth + sync.remote + subscription = 3 计划面；运行时热快照可压到 1–2 网络
    expect(countPlannedRemoteFaces(plan)).toBeLessThanOrEqual(3)
  })

  it('切标签未过期：account 热远端 sync 为 0', () => {
    const now = 8_000_000
    const plan = planSettingsSectionDataLoad({
      section: 'account',
      remoteFetchedAtMs: now - 10_000,
      nowMs: now
    })
    expect(plan.syncRemoteStatus).toBe(false)
    expect(plan.accountDevices).toBe(true)
  })

  it('devices 仅 account 触发', () => {
    expect(
      planSettingsSectionDataLoad({ section: 'account', remoteFetchedAtMs: Date.now() })
        .accountDevices
    ).toBe(true)
    expect(
      planSettingsSectionDataLoad({ section: 'plan_usage', remoteFetchedAtMs: Date.now() })
        .accountDevices
    ).toBe(false)
  })
})

describe('settings-sync-status-apply', () => {
  it('remoteSkipped → 保留旧远端', () => {
    expect(
      resolveSyncRemoteApply({
        remoteSkipped: true,
        remoteCount: 9,
        lastRemoteFetchedAtMs: 100
      })
    ).toEqual({ nextRemoteCount: null, nextFetchedAtMs: undefined })
  })

  it('成功远端 → 写计数与墙钟', () => {
    const r = resolveSyncRemoteApply({
      remoteCount: 4,
      lastRemoteFetchedAtMs: null,
      nowMs: 50
    })
    expect(r.nextRemoteCount).toBe(4)
    expect(r.nextFetchedAtMs).toBe(50)
  })

  it('unknown 且超 maxStale → 清零', () => {
    const now = 1_000_000
    const r = resolveSyncRemoteApply({
      remoteStatusUnknown: true,
      remoteCount: 0,
      lastRemoteFetchedAtMs: now - SYNC_REMOTE_STATUS_MAX_STALE_MS - 1,
      nowMs: now
    })
    expect(r).toEqual({ nextRemoteCount: 0, nextFetchedAtMs: null })
  })
})
