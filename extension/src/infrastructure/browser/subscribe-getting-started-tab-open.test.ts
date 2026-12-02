import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import {
  shouldRefreshGettingStartedOnTabUpdated,
  subscribeGettingStartedTabOpen
} from '@/infrastructure/browser/subscribe-getting-started-tab-open'

describe('subscribe-getting-started-tab-open', () => {
  const onCreated = { addListener: vi.fn(), removeListener: vi.fn() }
  const onRemoved = { addListener: vi.fn(), removeListener: vi.fn() }
  const onUpdated = { addListener: vi.fn(), removeListener: vi.fn() }

  beforeEach(() => {
    vi.clearAllMocks()
    vi.stubGlobal('chrome', {
      tabs: { onCreated, onRemoved, onUpdated }
    })
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('shouldRefreshGettingStartedOnTabUpdated：url / GS url / complete 才刷新', () => {
    expect(shouldRefreshGettingStartedOnTabUpdated({ url: 'https://a.example' }, undefined)).toBe(
      true
    )
    expect(
      shouldRefreshGettingStartedOnTabUpdated({}, 'chrome-extension://x/getting-started.html')
    ).toBe(true)
    expect(
      shouldRefreshGettingStartedOnTabUpdated({ status: 'complete' }, 'https://a.example')
    ).toBe(true)
    expect(
      shouldRefreshGettingStartedOnTabUpdated({ status: 'loading' }, 'https://a.example')
    ).toBe(false)
    expect(shouldRefreshGettingStartedOnTabUpdated({}, 'https://a.example')).toBe(false)
  })

  it('subscribe：挂载三路监听；unsubscribe 卸下；updated 过滤正确', () => {
    const onChange = vi.fn()
    const stop = subscribeGettingStartedTabOpen(onChange)

    expect(onCreated.addListener).toHaveBeenCalledTimes(1)
    expect(onRemoved.addListener).toHaveBeenCalledTimes(1)
    expect(onUpdated.addListener).toHaveBeenCalledTimes(1)

    const created = onCreated.addListener.mock.calls[0]![0] as () => void
    const removed = onRemoved.addListener.mock.calls[0]![0] as () => void
    const updated = onUpdated.addListener.mock.calls[0]![0] as (
      tabId: number,
      changeInfo: { url?: string; status?: string },
      tab: { url?: string }
    ) => void

    created()
    removed()
    updated(1, { status: 'loading' }, { url: 'https://a.example' })
    updated(1, { url: 'chrome-extension://x/getting-started.html' }, {})
    updated(1, { status: 'complete' }, { url: 'https://a.example' })

    expect(onChange).toHaveBeenCalledTimes(4)

    stop()
    expect(onCreated.removeListener).toHaveBeenCalledWith(created)
    expect(onRemoved.removeListener).toHaveBeenCalledWith(removed)
    expect(onUpdated.removeListener).toHaveBeenCalledWith(updated)
  })
})
