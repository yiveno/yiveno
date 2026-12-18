/**
 * 白名单字段丢弃 + payload 无原文断言。
 */
import { describe, expect, it } from 'vitest'

import { whitelistProbeSample } from '@/dev/metric-probe/whitelist'

describe('link-failure-rate 白名单', () => {
  it('丢弃未声明字段；保留链路/cause/计数', () => {
    const r = whitelistProbeSample({
      probeId: 'link-failure-rate',
      value: 0.5,
      linkName: 'hosted-understand',
      cause: 'timeout',
      sampleCount: 10,
      failureCount: 5,
      consecutiveFailures: 3,
      clue: 'MUST_NOT_LEAK_CLUE',
      title: 'secret-title',
      url: 'https://example.com/private',
      note: 'user-note',
      accountId: 'acc_xxx'
    })
    expect(r.ok).toBe(true)
    if (!r.ok) {
      return
    }
    expect(r.droppedFieldCount).toBeGreaterThanOrEqual(4)
    expect(r.sample.linkName).toBe('hosted-understand')
    expect(r.sample.cause).toBe('timeout')
    expect(r.sample.sampleCount).toBe(10)
    expect(r.sample.failureCount).toBe(5)
    const json = JSON.stringify(r.sample)
    expect(json).not.toContain('MUST_NOT_LEAK')
    expect(json).not.toContain('secret-title')
    expect(json).not.toContain('example.com')
    expect(json).not.toContain('user-note')
    expect(json).not.toContain('acc_xxx')
  })

  it('sync-backlog 只保留年龄与条数', () => {
    const r = whitelistProbeSample({
      probeId: 'sync-backlog',
      value: 45,
      linkName: 'sync-push',
      backlogAgeMinutes: 45,
      backlogCount: 3,
      clue: 'nope'
    })
    expect(r.ok).toBe(true)
    if (!r.ok) {
      return
    }
    expect(r.sample.backlogAgeMinutes).toBe(45)
    expect(r.sample.backlogCount).toBe(3)
    expect(JSON.stringify(r.sample)).not.toContain('nope')
  })
})
