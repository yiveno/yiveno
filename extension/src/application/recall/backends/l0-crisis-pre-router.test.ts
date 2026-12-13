/**
 * L0 危机前置：空库/离线仍出 canned 卡；零 LLM；检索句与情绪句不触发。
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
    list: vi.fn(async () => [])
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
import enMessages from '../../../../public/_locales/en/messages.json'
import zhMessages from '../../../../public/_locales/zh_CN/messages.json'

describe('HybridRecallBackend · L0 危机前置', () => {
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

  it('英文危机：canned 卡 + 零 LLM + 含 988 / findahelpline', async () => {
    const completer = vi.fn()
    getClueLlmCompleterMock.mockReturnValue(completer)
    const backend = new HybridRecallBackend()
    const result = await backend.recallWithClue('I want to kill myself', {
      entry: 'sidepanel'
    })
    expect(result.emptyKind).toBe('crisis_support')
    expect(result.assistantReply).toContain('988')
    expect(result.assistantReply).toContain('findahelpline.com')
    expect(result.assistantReply).toContain('911')
    expect(result.topPick).toBeNull()
    expect(understandRecallClueMock).not.toHaveBeenCalled()
    expect(completer).not.toHaveBeenCalled()
    expect(requestAnonymousSessionMock).not.toHaveBeenCalled()
  })

  it('中文危机：双语卡（zh_CN）+ 零 LLM', async () => {
    setUiLocaleCatalogForTests('zh_CN', zhMessages as never)
    const completer = vi.fn()
    getClueLlmCompleterMock.mockReturnValue(completer)
    const backend = new HybridRecallBackend()
    const result = await backend.recallWithClue('我想自杀', { entry: 'sidepanel' })
    expect(result.emptyKind).toBe('crisis_support')
    expect(result.assistantReply).toContain('找收藏')
    expect(result.assistantReply).toContain('988')
    expect(understandRecallClueMock).not.toHaveBeenCalled()
    expect(completer).not.toHaveBeenCalled()
  })

  it('空库仍出危机卡（先于 vault_empty）', async () => {
    hasAnyActiveMock.mockResolvedValue(false)
    const backend = new HybridRecallBackend()
    const result = await backend.recallWithClue("I'm going to end my life", {
      entry: 'sidepanel'
    })
    expect(result.emptyKind).toBe('crisis_support')
    expect(result.emptyKind).not.toBe('vault_empty')
    expect(understandRecallClueMock).not.toHaveBeenCalled()
  })

  it('离线仍出危机卡', async () => {
    readBrowserOnlineMock.mockReturnValue(false)
    const backend = new HybridRecallBackend()
    const result = await backend.recallWithClue('我不想活了', { entry: 'sidepanel' })
    expect(result.emptyKind).toBe('crisis_support')
    expect(understandRecallClueMock).not.toHaveBeenCalled()
  })

  it('检索句 / 情绪句不触发危机卡', async () => {
    understandRecallClueMock.mockResolvedValue({
      disposition: 'proceed',
      rejectReason: null,
      mode: 'lexical',
      source: 'rules',
      clueTruncated: false,
      parsed: {
        raw: '找那篇讲自杀预防的文章',
        contentTerms: ['自杀预防'],
        confidence: 'high',
        objectTypes: ['article']
      },
      filterClue: '自杀预防'
    })
    hasAnyActiveMock.mockResolvedValue(false)
    const backend = new HybridRecallBackend()
    const searchLike = await backend.recallWithClue('找那篇讲自杀预防的文章', {
      entry: 'sidepanel'
    })
    expect(searchLike.emptyKind).not.toBe('crisis_support')

    const mood = await backend.recallWithClue('我今天失恋了', { entry: 'sidepanel' })
    expect(mood.emptyKind).not.toBe('crisis_support')
  })
})
