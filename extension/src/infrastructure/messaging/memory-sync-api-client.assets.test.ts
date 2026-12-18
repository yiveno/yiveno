/**
 * asset client：status 缺 assets / assets=null 透传未知语义；pull/push 路径。
 */

import { afterEach, describe, expect, it, vi } from 'vitest'

import {
  fetchRemoteSyncStatus,
  pullRemoteSyncAssets,
  pushRemoteSyncAssets
} from '@/infrastructure/messaging/memory-sync-api-client'

describe('memory-sync-api-client assets', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it('status 缺 assets 字段不崩且透传（未知）', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        Response.json({
          success: true,
          data: { remoteCount: 3, latestUpdatedAt: '2026-12-01T00:00:00.000Z' }
        })
      )
    )
    const data = await fetchRemoteSyncStatus('ydt_test')
    expect(data.remoteCount).toBe(3)
    expect(data.assets).toBeUndefined()
  })

  it('status assets=null 原样透传（未知，禁止当 0）', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        Response.json({
          success: true,
          data: {
            remoteCount: 1,
            latestUpdatedAt: null,
            assets: null
          }
        })
      )
    )
    const data = await fetchRemoteSyncStatus('ydt_test')
    expect(data.assets).toBeNull()
  })

  it('status assets 对象原样透传（云端存在数）', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        Response.json({
          success: true,
          data: {
            remoteCount: 0,
            latestUpdatedAt: null,
            assets: {
              preferenceCount: 0,
              bookmarkNoteCount: 0,
              latestAssetUpdatedAt: null
            }
          }
        })
      )
    )
    const data = await fetchRemoteSyncStatus('ydt_test')
    expect(data.assets).toEqual({
      preferenceCount: 0,
      bookmarkNoteCount: 0,
      latestAssetUpdatedAt: null
    })
  })

  it('pullRemoteSyncAssets 走 /assets/pull', async () => {
    const fetchMock = vi.fn(async (url: string) => {
      expect(String(url)).toContain('/api/memory/sync/assets/pull')
      return Response.json({
        success: true,
        data: { preference: null, bookmarkNotes: [] }
      })
    })
    vi.stubGlobal('fetch', fetchMock)
    const data = await pullRemoteSyncAssets('ydt_test', {
      since: '2026-12-01T00:00:00.000Z'
    })
    expect(data).toEqual({ preference: null, bookmarkNotes: [], noteEntries: [] })
    expect(fetchMock).toHaveBeenCalledOnce()
  })

  it('pushRemoteSyncAssets 走 /assets/push 并回传 written', async () => {
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      expect(String(url)).toContain('/api/memory/sync/assets/push')
      const body = JSON.parse(String(init?.body ?? '{}')) as {
        preference?: { text: string }
      }
      expect(body.preference?.text).toBe('hello')
      return Response.json({
        success: true,
        data: {
          written: { writtenPreferences: 1, writtenBookmarkNotes: 0 }
        }
      })
    })
    vi.stubGlobal('fetch', fetchMock)
    const result = await pushRemoteSyncAssets('ydt_test', {
      preference: {
        id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
        ownerId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
        text: 'hello',
        source: 'manual',
        createdAt: '2026-12-16T00:00:00.000Z',
        updatedAt: '2026-12-16T00:00:00.000Z'
      }
    })
    expect(result.written).toEqual({
      writtenPreferences: 1,
      writtenBookmarkNotes: 0
    })
  })
})
