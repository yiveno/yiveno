import { beforeEach, describe, expect, it, vi } from 'vitest'

import { BACKGROUND_MESSAGE_SCOPE } from '@/core/messaging/constants'
import { callBackground } from '@/infrastructure/messaging/background-client'

describe('callBackground', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('无 payload 型拼 scope+type 并 sendMessage', async () => {
    const sendMessage = vi.fn().mockResolvedValue({ ok: true })
    vi.stubGlobal('chrome', { runtime: { sendMessage } })

    const result = await callBackground('PING')
    expect(sendMessage).toHaveBeenCalledWith({
      scope: BACKGROUND_MESSAGE_SCOPE,
      type: 'PING'
    })
    expect(result).toEqual({ ok: true })
  })

  it('有 payload 型附带 payload', async () => {
    const sendMessage = vi.fn().mockResolvedValue({ ok: true })
    vi.stubGlobal('chrome', { runtime: { sendMessage } })

    await callBackground('SET_SYNC_ENABLED', { enabled: true })
    expect(sendMessage).toHaveBeenCalledWith({
      scope: BACKGROUND_MESSAGE_SCOPE,
      type: 'SET_SYNC_ENABLED',
      payload: { enabled: true }
    })
  })
})
