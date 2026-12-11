import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import {
  fetchAccountPreferredName,
  updateAccountPreferredName
} from '@/infrastructure/identity/account-profile-api-client'

describe('account-profile-api-client', () => {
  const originalFetch = globalThis.fetch

  beforeEach(() => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new Error('fetch not stubbed')
      })
    )
  })

  afterEach(() => {
    globalThis.fetch = originalFetch
  })

  it('GET 往返 preferredName；空白归一为空', async () => {
    vi.mocked(fetch).mockResolvedValueOnce(
      new Response(JSON.stringify({ success: true, data: { preferredName: '  Ada  ' } }), {
        status: 200
      })
    )
    await expect(fetchAccountPreferredName('ydt_token')).resolves.toBe('Ada')

    vi.mocked(fetch).mockResolvedValueOnce(
      new Response(JSON.stringify({ success: true, data: { preferredName: '   ' } }), {
        status: 200
      })
    )
    await expect(fetchAccountPreferredName('ydt_token')).resolves.toBe('')
  })

  it('PATCH 发送归一化称呼并返回服务端值', async () => {
    vi.mocked(fetch).mockResolvedValueOnce(
      new Response(JSON.stringify({ success: true, data: { preferredName: 'Qiwen' } }), {
        status: 200
      })
    )
    await expect(updateAccountPreferredName('ydt_token', '  Qiwen  ')).resolves.toBe('Qiwen')
    expect(vi.mocked(fetch).mock.calls[0]?.[1]).toMatchObject({
      method: 'PATCH',
      body: JSON.stringify({ preferredName: 'Qiwen' })
    })
  })
})
