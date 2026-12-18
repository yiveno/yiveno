/**
 * 白名单丢弃：未声明字段不得透传。
 */
import { describe, expect, it } from 'vitest'

import { whitelistProbeSample } from '@/dev/metric-probe/whitelist'

describe('metric-probe 白名单', () => {
  it('丢弃未声明字段并计数', () => {
    const r = whitelistProbeSample({
      probeId: 'cls-probe',
      value: 0.02,
      page: 'sidepanel.html',
      clue: 'MUST_NOT_LEAK',
      title: 'secret',
      url: 'https://example.com'
    })
    expect(r.ok).toBe(true)
    if (!r.ok) {
      return
    }
    expect(r.droppedFieldCount).toBe(3)
    expect(r.sample).toEqual({
      probeId: 'cls-probe',
      value: 0.02,
      page: 'sidepanel.html'
    })
    expect(JSON.stringify(r.sample)).not.toContain('MUST_NOT_LEAK')
    expect(JSON.stringify(r.sample)).not.toContain('example.com')
  })

  it('未知探针整样本丢弃', () => {
    const r = whitelistProbeSample({ probeId: 'not-registered', value: 1 })
    expect(r.ok).toBe(false)
    if (r.ok) {
      return
    }
    expect(r.reason).toBe('unknown_probe')
  })
})
