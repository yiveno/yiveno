/**
 * 积压探针门禁：未登录 / 离线 / 未开启不报；同 buildId 去重；清零重置。
 */
import { describe, expect, it } from 'vitest'

import { evaluateSyncBacklog } from '@/infrastructure/debug/link-failure-rate/backlog'

const BUILD = 'build-backlog-1'
const oldIso = new Date(Date.now() - 45 * 60_000).toISOString()

describe('evaluateSyncBacklog', () => {
  it('未开启 / 未登录 / 离线不报', () => {
    const base = {
      syncEnabled: true,
      signedIn: true,
      online: true,
      pendingCount: 3,
      oldestPendingUpdatedAt: oldIso,
      nowMs: Date.now()
    }
    expect(
      evaluateSyncBacklog({ reportedForBuildId: null }, BUILD, {
        ...base,
        syncEnabled: false
      }).shouldEmit
    ).toBe(false)
    expect(
      evaluateSyncBacklog({ reportedForBuildId: null }, BUILD, {
        ...base,
        signedIn: false
      }).shouldEmit
    ).toBe(false)
    expect(
      evaluateSyncBacklog({ reportedForBuildId: null }, BUILD, {
        ...base,
        online: false
      }).shouldEmit
    ).toBe(false)
  })

  it('年龄≥30 分钟触发；同 buildId 不重复', () => {
    const input = {
      syncEnabled: true,
      signedIn: true,
      online: true,
      pendingCount: 2,
      oldestPendingUpdatedAt: oldIso,
      nowMs: Date.now()
    }
    const first = evaluateSyncBacklog({ reportedForBuildId: null }, BUILD, input)
    expect(first.shouldEmit).toBe(true)
    expect(first.ageMinutes).toBeGreaterThanOrEqual(30)

    const second = evaluateSyncBacklog({ reportedForBuildId: BUILD }, BUILD, input)
    expect(second.shouldEmit).toBe(false)
  })

  it('pending 清零 → clearReported', () => {
    const r = evaluateSyncBacklog({ reportedForBuildId: BUILD }, BUILD, {
      syncEnabled: true,
      signedIn: true,
      online: true,
      pendingCount: 0,
      oldestPendingUpdatedAt: null
    })
    expect(r.clearReported).toBe(true)
    expect(r.shouldEmit).toBe(false)
  })

  it('年龄不足 30 分钟不报', () => {
    const recent = new Date(Date.now() - 10 * 60_000).toISOString()
    const r = evaluateSyncBacklog({ reportedForBuildId: null }, BUILD, {
      syncEnabled: true,
      signedIn: true,
      online: true,
      pendingCount: 1,
      oldestPendingUpdatedAt: recent,
      nowMs: Date.now()
    })
    expect(r.shouldEmit).toBe(false)
    expect(r.ageMinutes).toBeLessThan(30)
  })
})
