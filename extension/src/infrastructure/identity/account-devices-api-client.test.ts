/**
 * 设备 API 客户端：成功解析与失败归因。
 */

import { afterEach, describe, expect, it, vi } from 'vitest'

import {
  fetchAccountDevices,
  renameAccountDeviceRemote,
  revokeAccountDeviceRemote
} from '@/infrastructure/identity/account-devices-api-client'
import { FetchFailureError } from '@/infrastructure/logging/fetch-failure'

describe('account-devices-api-client', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('list 成功解析设备行；GET 不带 Content-Type', async () => {
    const fetchMock = vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            success: true,
            data: {
              devices: [
                {
                  deviceId: '11111111-1111-4111-8111-111111111111',
                  name: 'Mac',
                  platform: 'macOS',
                  lastSeenAt: '2026-12-01T00:00:00.000Z',
                  createdAt: '2026-11-01T00:00:00.000Z',
                  extensionId: null,
                  browserVersion: 'Chrome 131'
                }
              ]
            }
          }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        )
    )
    vi.stubGlobal('fetch', fetchMock)
    const devices = await fetchAccountDevices('ydt_token')
    expect(devices).toHaveLength(1)
    expect(devices[0]?.name).toBe('Mac')
    expect(fetchMock).toHaveBeenCalled()
    const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit]
    const headers = new Headers(init.headers)
    expect(headers.get('authorization')).toBe('Bearer ydt_token')
    expect(headers.get('content-type')).toBeNull()
  })

  it('rename 失败抛 FetchFailureError', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(JSON.stringify({ error: 'invalid_name' }), {
            status: 400,
            headers: { 'content-type': 'application/json' }
          })
      )
    )
    await expect(
      renameAccountDeviceRemote('ydt_token', '11111111-1111-4111-8111-111111111111', 'x')
    ).rejects.toBeInstanceOf(FetchFailureError)
  })

  it('revoke 成功', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(JSON.stringify({ success: true, data: { revoked: true } }), {
            status: 200,
            headers: { 'content-type': 'application/json' }
          })
      )
    )
    await expect(
      revokeAccountDeviceRemote('ydt_token', '11111111-1111-4111-8111-111111111111')
    ).resolves.toBeUndefined()
  })
})
