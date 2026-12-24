/**
 * CLS 探针 warn 单行格式：可读、无 [object Object]。
 */
import { describe, expect, it } from 'vitest'

import {
  formatClsProbeSources,
  formatClsProbeWarnLine
} from '@/infrastructure/debug/cls-probe/cls-probe-format'

describe('formatClsProbeWarnLine', () => {
  it('单条 / 累计含 value、cumulative、page、sources、hadRecentInput、startTime', () => {
    const single = formatClsProbeWarnLine('single', {
      value: 0.03001,
      cumulative: 0.0747,
      page: 'settings.html?section=personalization',
      sources: [
        'button.settings-field-row.settings-field-row--nav-row',
        'div.settings-personalization-understanding-fixed'
      ],
      hadRecentInput: false,
      startTime: 123.4
    })
    expect(single).toContain('[yiveno][cls-probe] 单条 layout-shift > 0.01')
    expect(single).toContain('value=0.03001')
    expect(single).toContain('cumulative=0.0747')
    expect(single).toContain('page=settings.html?section=personalization')
    expect(single).toContain(
      'sources=button.settings-field-row.settings-field-row--nav-row, div.settings-personalization-understanding-fixed'
    )
    expect(single).toContain('hadRecentInput=false')
    expect(single).toContain('startTime=123.4')
    expect(single).not.toContain('[object Object]')
    expect(single).not.toContain('\n')

    const cumulative = formatClsProbeWarnLine('cumulative', {
      value: 0.02,
      cumulative: 0.06,
      page: 'vault.html',
      sources: [],
      hadRecentInput: true,
      startTime: 1
    })
    expect(cumulative).toContain('[yiveno][cls-probe] 累计 CLS > 0.05')
    expect(cumulative).toContain('sources=(空)')
    expect(cumulative).not.toContain('[object Object]')
  })

  it('formatClsProbeSources 空明示', () => {
    expect(formatClsProbeSources([])).toBe('(空)')
    expect(formatClsProbeSources(['a', 'b'])).toBe('a, b')
  })
})
