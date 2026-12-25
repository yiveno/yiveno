import { beforeEach, describe, expect, it, vi } from 'vitest'

const { maybeEnqueueFormalSession401RemapMock, enforceSyncRequiresProMock } = vi.hoisted(() => ({
  maybeEnqueueFormalSession401RemapMock: vi.fn(),
  enforceSyncRequiresProMock: vi.fn()
}))

vi.mock('@/application/auth/formal-session-401-remap', () => ({
  maybeEnqueueFormalSession401Remap: (...args: unknown[]) =>
    maybeEnqueueFormalSession401RemapMock(...args)
}))

vi.mock('@/infrastructure/identity/subscription-service', () => ({
  enforceSyncRequiresPro: (...args: unknown[]) => enforceSyncRequiresProMock(...args)
}))

import { FetchFailureError } from '@/infrastructure/logging/fetch-failure'
import { applyAssetAuthLinkage } from '@/application/sync/asset-auth-linkage'

function httpErr(status: number, message: string): FetchFailureError {
  return new FetchFailureError({
    failureKind: 'http',
    url: 'http://localhost/api/memory/sync/assets',
    status,
    message
  })
}

describe('applyAssetAuthLinkage · P1-08', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    maybeEnqueueFormalSession401RemapMock.mockResolvedValue(true)
    enforceSyncRequiresProMock.mockResolvedValue(undefined)
  })

  it('401 → remap；不 enforce', async () => {
    const err = httpErr(401, 'invalid_token')
    await applyAssetAuthLinkage(err)
    expect(maybeEnqueueFormalSession401RemapMock).toHaveBeenCalledWith(err)
    expect(enforceSyncRequiresProMock).not.toHaveBeenCalled()
  })

  it('403 pro_required → enforce({ serverProRequired: true })；不 remap', async () => {
    const err = httpErr(403, 'pro_required')
    await applyAssetAuthLinkage(err)
    expect(enforceSyncRequiresProMock).toHaveBeenCalledWith({ serverProRequired: true })
    expect(maybeEnqueueFormalSession401RemapMock).not.toHaveBeenCalled()
  })

  it('403 owner_mismatch → 零联动', async () => {
    await applyAssetAuthLinkage(httpErr(403, 'owner_mismatch'))
    expect(maybeEnqueueFormalSession401RemapMock).not.toHaveBeenCalled()
    expect(enforceSyncRequiresProMock).not.toHaveBeenCalled()
  })

  it('网络错误 → 零联动', async () => {
    await applyAssetAuthLinkage(
      new FetchFailureError({
        failureKind: 'network',
        url: 'http://localhost/api/memory/sync/assets',
        message: 'Failed to fetch'
      })
    )
    expect(maybeEnqueueFormalSession401RemapMock).not.toHaveBeenCalled()
    expect(enforceSyncRequiresProMock).not.toHaveBeenCalled()
  })
})
