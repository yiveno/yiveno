/**
 * 保存时回响 handler：解析不计 shown；展示后 CAPTURE_ECHO_SHOWN 才计数。
 */

import { beforeEach, describe, expect, it, vi } from 'vitest'

const searchVaultMock = vi.hoisted(() => vi.fn())
const resolveEchoMock = vi.hoisted(() => vi.fn())
const buildPresentationMock = vi.hoisted(() => vi.fn())
const recordShownMock = vi.hoisted(() => vi.fn())
const recordOpenMock = vi.hoisted(() => vi.fn())

vi.mock('@/application/vault/vault-keyword-search', () => ({
  searchVaultByOmniboxKeyword: searchVaultMock
}))

vi.mock('@/core/recall/resolve-capture-echo', () => ({
  buildCaptureEchoVaultQuery: (text: string) =>
    text.trim().length >= 8 ? text.slice(0, 20) : null,
  resolveCaptureEcho: resolveEchoMock
}))

vi.mock('@/core/recall/capture-echo-presentation', () => ({
  buildCaptureEchoPresentation: buildPresentationMock
}))

vi.mock('@/core/recall/memory-open-href', () => ({
  getMemoryItemOpenHref: () => 'https://example.com/open'
}))

vi.mock('@/infrastructure/analytics/capture-echo-telemetry', () => ({
  recordCaptureEchoShown: recordShownMock,
  recordCaptureEchoOpenClicked: recordOpenMock
}))

vi.mock('@/infrastructure/logging/logger', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() }
}))

import {
  handleCaptureEchoOpenClicked,
  handleCaptureEchoShown,
  handleResolveCaptureEcho
} from '@/background/handlers/capture-echo-handler'

describe('handleResolveCaptureEcho', () => {
  beforeEach(() => {
    searchVaultMock.mockReset()
    resolveEchoMock.mockReset()
    buildPresentationMock.mockReset()
    recordShownMock.mockReset()
    vi.stubGlobal('chrome', {
      runtime: { getURL: (path: string) => `chrome-extension://id/${path}` }
    })
  })

  it('词项不足 → echo null', async () => {
    const response = await handleResolveCaptureEcho({ selectedText: 'hi' })
    expect(response).toEqual({ ok: true, echo: null })
    expect(searchVaultMock).not.toHaveBeenCalled()
    expect(recordShownMock).not.toHaveBeenCalled()
  })

  it('有命中 → DTO 且不计 shown', async () => {
    searchVaultMock.mockResolvedValue({ items: [{ id: 'a' }], total: 1 })
    resolveEchoMock.mockReturnValue({
      item: {
        id: '11111111-1111-4111-8111-111111111111',
        type: 'bookmark',
        payload: { url: 'https://example.com', title: 'T' },
        clues: {},
        createdAt: '2020-01-01T00:00:00.000Z'
      },
      tier: 0,
      matchedTermCount: 2,
      noteFullMatch: true
    })
    buildPresentationMock.mockReturnValue({
      memoryItemId: '11111111-1111-4111-8111-111111111111',
      item: { id: '11111111-1111-4111-8111-111111111111' },
      relativeTime: '3 months ago',
      hasNote: true,
      preview: 'note'
    })

    const response = await handleResolveCaptureEcho({
      selectedText: 'enough terms here for query'
    })
    expect(response.ok).toBe(true)
    if (!response.ok || !('echo' in response) || !response.echo) {
      throw new Error('expected echo')
    }
    expect(response.echo.openHref).toBe('https://example.com/open')
    expect(response.echo.tier).toBe(0)
    expect(recordShownMock).not.toHaveBeenCalled()
  })

  it('超长选区超过 10000 → Zod 拒绝', async () => {
    const response = await handleResolveCaptureEcho({
      selectedText: 'x'.repeat(10_001)
    })
    expect(response.ok).toBe(false)
    expect(recordShownMock).not.toHaveBeenCalled()
  })
})

describe('handleCaptureEchoShown', () => {
  beforeEach(() => {
    recordShownMock.mockReset()
  })

  it('展示后记 shown → telemetrySession', () => {
    recordShownMock.mockReturnValue({
      taskId: '22222222-2222-4222-8222-222222222222',
      traceId: '22222222-2222-4222-8222-222222222222',
      memoryItemId: '11111111-1111-4111-8111-111111111111'
    })
    const response = handleCaptureEchoShown({
      memoryItemId: '11111111-1111-4111-8111-111111111111',
      tier: 0
    })
    expect(response).toEqual({
      ok: true,
      telemetrySession: {
        taskId: '22222222-2222-4222-8222-222222222222',
        traceId: '22222222-2222-4222-8222-222222222222',
        memoryItemId: '11111111-1111-4111-8111-111111111111'
      }
    })
    expect(recordShownMock).toHaveBeenCalledWith({
      memoryItemId: '11111111-1111-4111-8111-111111111111',
      tier: 0
    })
  })
})

describe('handleCaptureEchoOpenClicked', () => {
  it('合法 payload → ok', () => {
    const response = handleCaptureEchoOpenClicked({
      taskId: '22222222-2222-4222-8222-222222222222',
      traceId: '22222222-2222-4222-8222-222222222222',
      memoryItemId: '11111111-1111-4111-8111-111111111111'
    })
    expect(response).toEqual({ ok: true })
    expect(recordOpenMock).toHaveBeenCalled()
  })
})
