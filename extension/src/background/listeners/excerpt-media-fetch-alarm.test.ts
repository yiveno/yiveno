import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/background/bootstrap-ready', () => ({
  ensureBackgroundBootstrapped: vi.fn(async () => undefined)
}))

vi.mock('@/application/memory/excerpt-media-queue', () => ({
  EXCERPT_MEDIA_FETCH_ALARM_NAME: 'yiveno.excerpt-media-fetch',
  kickExcerptMediaQueue: vi.fn(),
  recoverExcerptMediaQueueOnStartup: vi.fn(async () => undefined)
}))

import { ensureBackgroundBootstrapped } from '@/background/bootstrap-ready'
import {
  isExcerptMediaFetchAlarmListenerRegistered,
  registerExcerptMediaFetchAlarmListener,
  resetExcerptMediaFetchAlarmListenerForTests
} from '@/background/listeners/excerpt-media-fetch-alarm'
import {
  EXCERPT_MEDIA_FETCH_ALARM_NAME,
  kickExcerptMediaQueue,
  recoverExcerptMediaQueueOnStartup
} from '@/application/memory/excerpt-media-queue'

describe('excerpt-media-fetch-alarm', () => {
  beforeEach(() => {
    resetExcerptMediaFetchAlarmListenerForTests()
    vi.clearAllMocks()
    vi.stubGlobal('chrome', {
      alarms: {
        onAlarm: { addListener: vi.fn() }
      }
    })
  })

  it('registerExcerptMediaFetchAlarmListener 幂等注册 onAlarm', async () => {
    registerExcerptMediaFetchAlarmListener()
    registerExcerptMediaFetchAlarmListener()
    expect(chrome.alarms.onAlarm.addListener).toHaveBeenCalledTimes(1)
    expect(isExcerptMediaFetchAlarmListenerRegistered()).toBe(true)
    await vi.waitFor(() => {
      expect(recoverExcerptMediaQueueOnStartup).toHaveBeenCalled()
    })
  })

  it('onAlarm 匹配名前先 await bootstrap 再踢队列', async () => {
    registerExcerptMediaFetchAlarmListener()
    const onAlarm = (chrome.alarms.onAlarm.addListener as ReturnType<typeof vi.fn>).mock
      .calls[0]?.[0] as (alarm: chrome.alarms.Alarm) => void
    onAlarm({ name: EXCERPT_MEDIA_FETCH_ALARM_NAME } as chrome.alarms.Alarm)
    await vi.waitFor(() => {
      expect(ensureBackgroundBootstrapped).toHaveBeenCalled()
      expect(kickExcerptMediaQueue).toHaveBeenCalled()
    })
  })
})
