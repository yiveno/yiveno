/**
 * 保存时回响 handler：解析不计 shown；展示后 CAPTURE_ECHO_SHOWN 才计数。
 */

import { beforeEach, describe, expect, it, vi } from 'vitest'

const searchVaultMock = vi.hoisted(() => vi.fn())
const resolveEchoMock = vi.hoisted(() => vi.fn())
const buildPresentationMock = vi.hoisted(() => vi.fn())
const recordShownMock = vi.hoisted(() => vi.fn())
const recordOpenMock = vi.hoisted(() => vi.fn())
const getUserSettingsMock = vi.hoisted(() => vi.fn())
const readCooldownMock = vi.hoisted(() => vi.fn())
const isOnCooldownMock = vi.hoisted(() => vi.fn())
const markCooldownMock = vi.hoisted(() => vi.fn())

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

vi.mock('@/infrastructure/settings/user-settings-service', () => ({
  getUserSettings: (...args: unknown[]) => getUserSettingsMock(...args)
}))

vi.mock('@/infrastructure/storage/capture-echo-cooldown-storage', () => ({
  readCaptureEchoCooldownBag: (...args: unknown[]) => readCooldownMock(...args),
  isCaptureEchoOnCooldown: (...args: unknown[]) => isOnCooldownMock(...args),
  markCaptureEchoCooldown: (...args: unknown[]) => markCooldownMock(...args)
}))

vi.mock('@/infrastructure/logging/logger', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() }
}))

import {
  handleCaptureEchoOpenClicked,
  handleCaptureEchoShown,
  handleResolveCaptureEcho
} from '@/background/handlers/capture-echo-handler'

const echoHit = {
  item: {
    id: '11111111-1111-4111-8111-111111111111',
    type: 'bookmark' as const,
    payload: { url: 'https://example.com', title: 'T' },
    clues: {},
    createdAt: '2020-01-01T00:00:00.000Z'
  },
  tier: 0 as const,
  matchedTermCount: 2,
  noteFullMatch: true
}

describe('handleResolveCaptureEcho', () => {
  beforeEach(() => {
    searchVaultMock.mockReset()
    resolveEchoMock.mockReset()
    buildPresentationMock.mockReset()
    recordShownMock.mockReset()
    getUserSettingsMock.mockReset()
    readCooldownMock.mockReset()
    isOnCooldownMock.mockReset()
    markCooldownMock.mockReset()
    getUserSettingsMock.mockResolvedValue({ captureEchoEnabled: true })
    readCooldownMock.mockResolvedValue({ byId: {} })
    isOnCooldownMock.mockReturnValue(false)
    markCooldownMock.mockResolvedValue(undefined)
    vi.stubGlobal('chrome', {
      runtime: { getURL: (path: string) => `chrome-extension://id/${path}` }
    })
  })

  it('开关关 → 不查库、echo null', async () => {
    getUserSettingsMock.mockResolvedValueOnce({ captureEchoEnabled: false })
    const response = await handleResolveCaptureEcho({
      selectedText: 'enough terms here for query'
    })
    expect(response).toEqual({ ok: true, echo: null })
    expect(searchVaultMock).not.toHaveBeenCalled()
    expect(resolveEchoMock).not.toHaveBeenCalled()
  })

  it('词项不足 → echo null', async () => {
    const response = await handleResolveCaptureEcho({ selectedText: 'hi' })
    expect(response).toEqual({ ok: true, echo: null })
    expect(searchVaultMock).not.toHaveBeenCalled()
    expect(recordShownMock).not.toHaveBeenCalled()
  })

  it('有命中 → DTO 且不计 shown', async () => {
    searchVaultMock.mockResolvedValue({ items: [{ id: 'a' }], total: 1 })
    resolveEchoMock.mockReturnValue(echoHit)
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
    expect(searchVaultMock).toHaveBeenCalledWith(
      expect.objectContaining({ includeChromeBookmarkLeaves: false })
    )
  })

  it('冷却期内同条 → echo null、不返回命中', async () => {
    searchVaultMock.mockResolvedValue({ items: [{ id: 'a' }], total: 1 })
    resolveEchoMock.mockReturnValue(echoHit)
    isOnCooldownMock.mockReturnValue(true)

    const response = await handleResolveCaptureEcho({
      selectedText: 'enough terms here for query'
    })
    expect(response).toEqual({ ok: true, echo: null })
    expect(buildPresentationMock).not.toHaveBeenCalled()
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
    markCooldownMock.mockReset()
    markCooldownMock.mockResolvedValue(undefined)
  })

  it('展示后记 shown → telemetrySession，并写入冷却', async () => {
    recordShownMock.mockReturnValue({
      taskId: '22222222-2222-4222-8222-222222222222',
      traceId: '22222222-2222-4222-8222-222222222222',
      memoryItemId: '11111111-1111-4111-8111-111111111111'
    })
    const response = await handleCaptureEchoShown({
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
    expect(markCooldownMock).toHaveBeenCalledWith('11111111-1111-4111-8111-111111111111')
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
