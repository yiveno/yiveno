/**
 * 详情媒体会话：卸载 revoke；轮询间隔门控。
 */
import { createApp, defineComponent, nextTick, ref } from 'vue'
import { afterEach, describe, expect, it, vi } from 'vitest'

import * as loadMod from '@/application/memory/load-excerpt-media-display'
import {
  EXCERPT_MEDIA_POLL_INTERVAL_MS,
  useExcerptMediaSession
} from '@/pages/detail/excerpt-markdown/excerpt-media-session'

describe('useExcerptMediaSession', () => {
  afterEach(() => {
    vi.restoreAllMocks()
    vi.useRealTimers()
  })

  it('卸载时调用 revokeAll；间隔不少于 2s', async () => {
    vi.useFakeTimers()
    const revokeAll = vi.fn()
    const load = vi.spyOn(loadMod, 'loadExcerptMediaDisplaySnapshot').mockResolvedValue({
      entries: [
        {
          refId: 'r',
          refKey: 'k',
          sourceUrl: 'https://cdn.example.com/a.png',
          status: 'pending',
          failureCode: null,
          firstFrameOnly: false,
          width: null,
          height: null,
          objectUrl: null
        }
      ],
      revokeAll
    })

    const ownerId = ref<string | null>('11111111-1111-4111-8111-111111111111')
    const memoryItemId = ref<string | null>('22222222-2222-4222-8222-222222222222')

    const Comp = defineComponent({
      setup() {
        useExcerptMediaSession({ ownerId, memoryItemId })
        return () => null
      }
    })
    const root = document.createElement('div')
    document.body.appendChild(root)
    const app = createApp(Comp)
    app.mount(root)
    await vi.waitFor(() => expect(load).toHaveBeenCalledTimes(1))

    await vi.advanceTimersByTimeAsync(EXCERPT_MEDIA_POLL_INTERVAL_MS - 1)
    expect(load).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(1)
    await vi.waitFor(() => expect(load).toHaveBeenCalledTimes(2))

    app.unmount()
    root.remove()
    expect(revokeAll).toHaveBeenCalled()
    await nextTick()
  })
})
