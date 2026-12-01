/**
 * 画像 handler：常驻入口 GET_PORTRAIT_SUMMARY。
 */

import { beforeEach, describe, expect, it, vi } from 'vitest'

const loadPortraitSummaryMock = vi.hoisted(() => vi.fn())

vi.mock('@/application/portrait/resolve-portrait-inspect', () => ({
  loadPortraitSummary: loadPortraitSummaryMock
}))

vi.mock('@/application/portrait/promote-portrait-facts', () => ({
  approvePortraitFact: vi.fn(),
  declinePortraitFact: vi.fn(),
  promotePortraitOnConfirm: vi.fn(),
  refutePortraitOnDismiss: vi.fn()
}))

vi.mock('@/infrastructure/logging/logger', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() }
}))

import { handleGetPortraitSummary } from '@/background/handlers/portrait-handler'
import type { PortraitSummary } from '@/core/portrait/build-portrait-summary'

const emptySummary: PortraitSummary = {
  empty: true,
  groups: {
    verified: [],
    corroborated: [],
    unconfirmed: [],
    contested: []
  },
  clusters: [],
  hiddenPendingItems: [],
  hiddenPendingCount: 0
}

describe('handleGetPortraitSummary', () => {
  beforeEach(() => {
    loadPortraitSummaryMock.mockReset()
  })

  it('成功 → { ok: true, summary }', async () => {
    loadPortraitSummaryMock.mockResolvedValue(emptySummary)
    const response = await handleGetPortraitSummary()
    expect(response).toEqual({ ok: true, summary: emptySummary })
  })

  it('loadPortraitSummary 抛错 → { ok: false, errorCode: PORTRAIT_FAILED }', async () => {
    loadPortraitSummaryMock.mockRejectedValue(new Error('idb_offline'))
    const response = await handleGetPortraitSummary()
    expect(response.ok).toBe(false)
    if (response.ok) {
      return
    }
    expect(response.errorCode).toBe('PORTRAIT_FAILED')
    expect(response.error).toBe('idb_offline')
  })
})
