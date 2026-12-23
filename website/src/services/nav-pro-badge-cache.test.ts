/**
 * nav-pro 缓存：userId 绑定 + 同页变更事件。
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import {
  clearNavIsProCache,
  readNavIsProCache,
  subscribeNavIsProCacheChanged,
  writeNavIsProCacheOnVerified
} from './nav-pro-badge-cache'

describe('nav-pro-badge-cache', () => {
  beforeEach(() => {
    clearNavIsProCache()
  })

  afterEach(() => {
    clearNavIsProCache()
  })

  it('userId 不一致时读为 null（换账号不串 Pro）', () => {
    writeNavIsProCacheOnVerified(true, 'user-a')
    expect(readNavIsProCache('user-a')).toBe(true)
    expect(readNavIsProCache('user-b')).toBeNull()
  })

  it('write 派发同页事件；clear 派发 isPro null', () => {
    const events: Array<{ isPro: boolean | null; userId: string | null }> = []
    const stop = subscribeNavIsProCacheChanged(detail => {
      events.push(detail)
    })
    writeNavIsProCacheOnVerified(false, 'user-a')
    clearNavIsProCache()
    stop()
    expect(events).toEqual([
      { isPro: false, userId: 'user-a' },
      { isPro: null, userId: null }
    ])
  })
})
