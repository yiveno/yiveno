/**
 * 本地 MCP：entry=mcp；非召回无对话回复；召回路径不回归。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const {
  understandRecallClueMock,
  getClueLlmCompleterMock,
  getClueLlmCompleterDetailedMock,
  hasAnyActiveMock,
  listForKeywordRecallMock,
  requestAnonymousSessionMock,
  readBrowserOnlineMock
} = vi.hoisted(() => ({
  understandRecallClueMock: vi.fn(),
  getClueLlmCompleterMock: vi.fn(),
  getClueLlmCompleterDetailedMock: vi.fn(),
  hasAnyActiveMock: vi.fn(),
  listForKeywordRecallMock: vi.fn(),
  requestAnonymousSessionMock: vi.fn(),
  readBrowserOnlineMock: vi.fn(() => true)
}))

vi.mock('@/core/recall/understand/understand-recall-clue', () => ({
  understandRecallClue: understandRecallClueMock
}))

vi.mock('@/application/recall/clue-llm-completer-registry', () => ({
  getClueLlmCompleter: getClueLlmCompleterMock,
  getClueLlmCompleterDetailed: getClueLlmCompleterDetailedMock
}))

vi.mock('@/application/recall/refresh-clue-llm-completer', () => ({
  ensureClueLlmCompleterReady: vi.fn(async () => undefined),
  refreshClueLlmCompleterFromDevConfig: vi.fn(async () => undefined)
}))

vi.mock('@/infrastructure/browser/browser-online', async importOriginal => {
  const actual = await importOriginal<typeof import('@/infrastructure/browser/browser-online')>()
  return {
    ...actual,
    readBrowserOnline: readBrowserOnlineMock
  }
})

vi.mock('@/application/memory/memory-item-service', () => ({
  memoryItemService: {
    hasAnyActive: hasAnyActiveMock,
    listForKeywordRecall: listForKeywordRecallMock,
    list: vi.fn(async () => []),
    getById: vi.fn(async () => null)
  }
}))

vi.mock('@/application/auth/request-trial-token-for-cloud', () => ({
  requestTrialTokenForCloudNeed: requestAnonymousSessionMock
}))

vi.mock('@/infrastructure/identity/worker-api-access-token', () => ({
  getWorkerApiAccessToken: vi.fn(async () => null)
}))

vi.mock('@/application/recall/apply-recall-context', () => ({
  applyPageContextToMatches: vi.fn((matches: unknown[]) => matches),
  applyStoredOutcomePairsToMatches: vi.fn(async (matches: unknown[]) => matches)
}))

import { HybridRecallBackend } from '@/application/recall/backends/hybrid-recall-backend'
import { setUiLocaleCatalogForTests } from '@/infrastructure/i18n/t'
import enMessages from '../../../public/_locales/en/messages.json'

describe('MCP entry · 跳过非召回回复', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    readBrowserOnlineMock.mockReturnValue(true)
    hasAnyActiveMock.mockResolvedValue(true)
    listForKeywordRecallMock.mockResolvedValue({ items: [], source: 'scan' as const })
    getClueLlmCompleterMock.mockReturnValue(vi.fn())
    getClueLlmCompleterDetailedMock.mockReturnValue(null)
    setUiLocaleCatalogForTests('en', enMessages as never)
  })

  afterEach(() => {
    setUiLocaleCatalogForTests('en', null)
  })

  it('MCP 非召回：no_match + 无 assistantReply；传 skipNonRecallReply', async () => {
    understandRecallClueMock.mockResolvedValue({
      disposition: 'proceed',
      rejectReason: null,
      mode: 'semantic',
      source: 'llm',
      clueTruncated: false,
      parsed: {
        raw: 'hello',
        contentTerms: [],
        confidence: 'low',
        intent: 'chitchat'
      },
      filterClue: ''
    })
    const backend = new HybridRecallBackend()
    const result = await backend.recallWithClue('hello there', { entry: 'mcp' })
    expect(result.outcome).toBe('no_match')
    expect(result.emptyKind).toBe('chitchat')
    expect(result.assistantReply).toBeUndefined()
    expect(understandRecallClueMock).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({ skipNonRecallReply: true })
    )
  })

  it('MCP 正常线索：走理解且非 chitchat 短路', async () => {
    understandRecallClueMock.mockResolvedValue({
      disposition: 'proceed',
      rejectReason: null,
      mode: 'semantic',
      source: 'llm',
      clueTruncated: false,
      parsed: {
        raw: 'cloudflare workers',
        contentTerms: ['cloudflare', 'workers'],
        confidence: 'high',
        intent: 'recall'
      },
      filterClue: 'cloudflare workers'
    })
    const backend = new HybridRecallBackend()
    const result = await backend.recallWithClue('cloudflare workers', { entry: 'mcp' })
    expect(result.emptyKind).not.toBe('chitchat')
    expect(understandRecallClueMock).toHaveBeenCalled()
    expect(listForKeywordRecallMock).toHaveBeenCalled()
  })
})
