/**
 * 偏好改写客户端：错误码归因映射（quota / provider / schema）。
 */
import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/infrastructure/identity/worker-api-access-token', () => ({
  getWorkerApiAccessToken: vi.fn(async () => 'test-token')
}))

vi.mock('@/infrastructure/logging/logger', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() }
}))

import { requestPreferenceOptimize } from '@/infrastructure/ai/preference-optimize-api-client'

describe('requestPreferenceOptimize', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.clearAllMocks()
  })

  it('成功返回 optimizedText', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => Response.json({ proposal: { optimizedText: 'smoothed note' }, model: 'x' }))
    )
    const res = await requestPreferenceOptimize({ text: 'raw note', locale: 'en' })
    expect(res).toEqual({ ok: true, optimizedText: 'smoothed note' })
  })

  it('429 → quota_exceeded', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => Response.json({ error: 'daily_limit', deferred: true }, { status: 429 }))
    )
    const res = await requestPreferenceOptimize({ text: 'raw', locale: 'en' })
    expect(res).toEqual({ ok: false, errorCode: 'quota_exceeded' })
  })

  it('provider_failed → provider_failed', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => Response.json({ error: 'provider_failed' }, { status: 502 }))
    )
    const res = await requestPreferenceOptimize({ text: 'raw', locale: 'zh_CN' })
    expect(res).toEqual({ ok: false, errorCode: 'provider_failed' })
  })

  it('schema_failed → schema_failed', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => Response.json({ error: 'schema_failed' }, { status: 502 }))
    )
    const res = await requestPreferenceOptimize({ text: 'raw', locale: 'en' })
    expect(res).toEqual({ ok: false, errorCode: 'schema_failed' })
  })

  it('2xx 但 proposal 缺字段 → schema_failed', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => Response.json({ proposal: {} }))
    )
    const res = await requestPreferenceOptimize({ text: 'raw', locale: 'en' })
    expect(res).toEqual({ ok: false, errorCode: 'schema_failed' })
  })
})
