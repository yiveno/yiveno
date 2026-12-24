/**
 * CLS 探针 page 标识：pathname + section/type 白名单。
 */
import { describe, expect, it } from 'vitest'

import { resolveClsProbePageId } from '@/infrastructure/debug/cls-probe/cls-probe-page-id'

describe('resolveClsProbePageId', () => {
  it('保留 section / type；丢弃其它查询参数', () => {
    expect(
      resolveClsProbePageId(
        '/chrome-extension://abc/settings.html',
        '?section=personalization&id=secret&foo=1'
      )
    ).toBe('settings.html?section=personalization')

    expect(resolveClsProbePageId('/detail.html', '?type=excerpt&id=mem-1')).toBe(
      'detail.html?type=excerpt'
    )
    expect(resolveClsProbePageId('/settings.html', '?section=privacy&type=excerpt&id=x')).toBe(
      'settings.html?section=privacy&type=excerpt'
    )

    expect(resolveClsProbePageId('/sidepanel.html', '')).toBe('sidepanel.html')
    expect(resolveClsProbePageId('/sidepanel.html', '?utm=x')).toBe('sidepanel.html')
  })
})
