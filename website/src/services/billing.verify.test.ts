import { afterEach, describe, expect, it, vi } from 'vitest'

import { verifyCheckoutSubscription } from './billing'

describe('verifyCheckoutSubscription', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it('HTTP 502 → transient（不报 failed）', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: false,
        status: 502,
        json: async () => ({ error: 'api_error' })
      })
    )
    const result = await verifyCheckoutSubscription('tok', 'sub_Iuaq622bbmmfOGrVTqdXv')
    expect(result).toEqual({ status: 'transient' })
  })

  it('网络异常 → transient（保留可重试语义）', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')))
    const result = await verifyCheckoutSubscription('tok', 'sub_Iuaq622bbmmfOGrVTqdXv')
    expect(result).toEqual({ status: 'transient' })
  })

  it('HTTP 403 → failed', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: false,
        status: 403,
        json: async () => ({ error: 'metadata_mismatch' })
      })
    )
    const result = await verifyCheckoutSubscription('tok', 'sub_Iuaq622bbmmfOGrVTqdXv')
    expect(result).toEqual({ status: 'failed' })
  })

  it('success body → ok', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => ({ success: true })
      })
    )
    const result = await verifyCheckoutSubscription('tok', 'sub_abc')
    expect(result).toEqual({ status: 'ok' })
  })
})
