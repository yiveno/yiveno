import { beforeEach, describe, expect, it, vi } from 'vitest'

const localGet = vi.fn()
const localSet = vi.fn()
const localRemove = vi.fn()

vi.stubGlobal('chrome', {
  storage: {
    local: {
      get: (...args: unknown[]) => localGet(...args),
      set: (...args: unknown[]) => localSet(...args),
      remove: (...args: unknown[]) => localRemove(...args)
    }
  }
})

vi.mock('@/infrastructure/logging/logger', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() }
}))

import {
  isWebsiteConnectBannerDismissedFor,
  resolveWebsiteConnectDismissUserKey,
  WEBSITE_CONNECT_BANNER_DISMISS_STORAGE_KEY,
  WEBSITE_CONNECT_DISMISS_SIGNED_IN_SENTINEL,
  writeWebsiteConnectBannerDismiss
} from '@/infrastructure/storage/website-connect-banner-dismiss-storage'

describe('website-connect-banner-dismiss-storage', () => {
  beforeEach(() => {
    localGet.mockReset()
    localSet.mockReset()
    localRemove.mockReset()
  })

  it('有 userId 用 userId；仅 signedIn 用哨兵；未登录 null', () => {
    expect(resolveWebsiteConnectDismissUserKey({ signedIn: true, userId: 'u-1' })).toBe('u-1')
    expect(resolveWebsiteConnectDismissUserKey({ signedIn: true, userId: null })).toBe(
      WEBSITE_CONNECT_DISMISS_SIGNED_IN_SENTINEL
    )
    expect(resolveWebsiteConnectDismissUserKey({ signedIn: false })).toBeNull()
  })

  it('写入后同账号判定已忽略；换账号未忽略', async () => {
    localSet.mockResolvedValue(undefined)
    await writeWebsiteConnectBannerDismiss('u-1')
    expect(localSet).toHaveBeenCalledWith({
      [WEBSITE_CONNECT_BANNER_DISMISS_STORAGE_KEY]: expect.objectContaining({
        websiteUserKey: 'u-1'
      })
    })

    localGet.mockResolvedValue({
      [WEBSITE_CONNECT_BANNER_DISMISS_STORAGE_KEY]: {
        websiteUserKey: 'u-1',
        dismissedAt: '2026-12-09T00:00:00.000Z'
      }
    })
    expect(await isWebsiteConnectBannerDismissedFor('u-1')).toBe(true)
    expect(await isWebsiteConnectBannerDismissedFor('u-2')).toBe(false)
  })
})
