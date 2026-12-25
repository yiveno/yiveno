/**
 * 偏好改写客户端：错误码归因映射（quota / provider / schema）+ 长文本前置门禁。
 */
import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/infrastructure/identity/worker-api-access-token', () => ({
  getWorkerApiAccessToken: vi.fn(async () => 'test-token')
}))

vi.mock('@/infrastructure/logging/logger', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() }
}))

import { PREFERENCE_OPTIMIZE_TEXT_MAX } from '@/core/preferences/preference-optimize-limit'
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

  it('接近 20000 字：触发前 input_too_long，不发 fetch', async () => {
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    const res = await requestPreferenceOptimize({
      text: 'x'.repeat(PREFERENCE_OPTIMIZE_TEXT_MAX + 1),
      locale: 'en'
    })
    expect(res).toEqual({ ok: false, errorCode: 'input_too_long' })
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('刚好上限长度仍可请求', async () => {
    const fetchMock = vi.fn(async () =>
      Response.json({ proposal: { optimizedText: 'ok' }, model: 'x' })
    )
    vi.stubGlobal('fetch', fetchMock)
    const res = await requestPreferenceOptimize({
      text: 'y'.repeat(PREFERENCE_OPTIMIZE_TEXT_MAX),
      locale: 'en'
    })
    expect(res).toEqual({ ok: true, optimizedText: 'ok' })
    expect(fetchMock).toHaveBeenCalledTimes(1)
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

  it('502 + quota_commit_failed → provider_failed（不折 quota_exceeded）', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => Response.json({ error: 'quota_commit_failed' }, { status: 502 }))
    )
    const res = await requestPreferenceOptimize({ text: 'raw', locale: 'en' })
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
