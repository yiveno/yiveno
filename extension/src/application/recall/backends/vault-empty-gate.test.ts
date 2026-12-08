/**
 * Hybrid 空库门禁：库存确认为空时短路，不调 LLM / 不检索。
 *
 * 已知近似（规则意图 fail-open 既定取舍，本批不扩词表）：
 * 规则意图未覆盖的问候语（如「你好」）在空库返回 vault_empty 而非闲聊回复。
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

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

vi.mock('@/application/auth/request-anonymous-session-for-cloud', () => ({
  requestAnonymousSessionForCloudNeed: requestAnonymousSessionMock
}))

vi.mock('@/infrastructure/identity/worker-api-access-token', () => ({
  getWorkerApiAccessToken: vi.fn(async () => null)
}))

vi.mock('@/application/recall/apply-recall-context', () => ({
  applyPageContextToMatches: vi.fn((matches: unknown[]) => matches),
  applyStoredOutcomePairsToMatches: vi.fn(async (matches: unknown[]) => matches)
}))

import { HybridRecallBackend } from '@/application/recall/backends/hybrid-recall-backend'

function proceedUnderstand(raw: string) {
  return {
    disposition: 'proceed' as const,
    rejectReason: null,
    mode: 'semantic' as const,
    source: 'llm' as const,
    clueTruncated: false,
    parsed: {
      raw,
      contentTerms: raw.split(/\s+/).filter(Boolean),
      confidence: 'high' as const
    },
    filterClue: raw
  }
}

describe('HybridRecallBackend · 空库门禁', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    readBrowserOnlineMock.mockReturnValue(true)
    listForKeywordRecallMock.mockResolvedValue({ items: [], source: 'scan' as const })
    getClueLlmCompleterDetailedMock.mockReturnValue(null)
  })

  it('空库 + 书签类线索 → vault_empty；completer 调用次数为 0；无 parsed', async () => {
    hasAnyActiveMock.mockResolvedValue(false)
    const completer = vi.fn()
    getClueLlmCompleterMock.mockReturnValue(completer)

    const backend = new HybridRecallBackend()
    const result = await backend.recallWithClue('tech related bookmarks', { entry: 'sidepanel' })

    expect(result.outcome).toBe('no_match')
    expect(result.emptyKind).toBe('vault_empty')
    expect(result.topPick).toBeNull()
    expect(result.alsoPossible).toEqual([])
    expect(result.totalRankedCount).toBe(0)
    expect(result.parsed).toBeUndefined()
    expect(result.recallFraming).toBeUndefined()
    expect(result.assistantReply).toBeUndefined()
    expect(result.visibleProgressStages).toEqual([])
    expect(result.understandSource).toBe('not_run')
    expect(result.pipelineTiming).toMatchObject({
      understandMs: 0,
      candidateLoadMs: 0,
      retrieveMs: 0,
      understandSource: 'not_run'
    })
    expect(result.pipelineTiming?.totalMs).toBeGreaterThanOrEqual(0)
    expect(completer).not.toHaveBeenCalled()
    expect(understandRecallClueMock).not.toHaveBeenCalled()
    expect(requestAnonymousSessionMock).not.toHaveBeenCalled()
    expect(listForKeywordRecallMock).not.toHaveBeenCalled()
  })

  it('空库 + 摘录类线索 → vault_empty；completer 调用次数为 0', async () => {
    hasAnyActiveMock.mockResolvedValue(false)
    const completer = vi.fn()
    getClueLlmCompleterMock.mockReturnValue(completer)

    const backend = new HybridRecallBackend()
    const result = await backend.recallWithClue('that excerpt about caching', {
      entry: 'sidepanel'
    })

    expect(result.emptyKind).toBe('vault_empty')
    expect(result.parsed).toBeUndefined()
    expect(completer).not.toHaveBeenCalled()
    expect(understandRecallClueMock).not.toHaveBeenCalled()
  })

  it('空库 + 规则可识别非召回意图（问号问题）→ 不拦截，进入理解流程', async () => {
    hasAnyActiveMock.mockResolvedValue(false)
    const completer = vi.fn()
    getClueLlmCompleterMock.mockReturnValue(completer)
    const reply = 'I am not a weather bot — want to find something you saved?'
    understandRecallClueMock.mockResolvedValue({
      disposition: 'proceed',
      rejectReason: null,
      mode: 'semantic',
      source: 'llm',
      clueTruncated: false,
      parsed: {
        raw: 'What time is it?',
        contentTerms: [],
        confidence: 'low',
        intent: 'question',
        assistantReply: reply
      },
      filterClue: ''
    })

    const backend = new HybridRecallBackend()
    const result = await backend.recallWithClue('What time is it?', { entry: 'sidepanel' })

    expect(result.emptyKind).not.toBe('vault_empty')
    expect(result.emptyKind).toBe('chitchat')
    expect(result.assistantReply).toBe(reply)
    expect(understandRecallClueMock).toHaveBeenCalled()
    expect(hasAnyActiveMock).not.toHaveBeenCalled()
  })

  it('库存探活失败 → 不拦截，进入理解流程；结果不含 vault_empty', async () => {
    hasAnyActiveMock.mockRejectedValue(new Error('idb unavailable'))
    const completer = vi.fn()
    getClueLlmCompleterMock.mockReturnValue(completer)
    understandRecallClueMock.mockResolvedValue(proceedUnderstand('Manifest V3'))

    const backend = new HybridRecallBackend()
    const result = await backend.recallWithClue('Manifest V3', { entry: 'sidepanel' })

    expect(result.emptyKind).not.toBe('vault_empty')
    expect(understandRecallClueMock).toHaveBeenCalled()
    expect(completer).not.toHaveBeenCalled() // completer 由 registry 注入理解层，不在此直调
  })

  it('空库 + 噪音线索 → rejected_noise，不是 vault_empty', async () => {
    hasAnyActiveMock.mockResolvedValue(false)
    getClueLlmCompleterMock.mockReturnValue(vi.fn())
    understandRecallClueMock.mockResolvedValue({
      disposition: 'reject_noise',
      rejectReason: 'keyboard_mash',
      mode: 'lexical',
      source: 'rejected_noise',
      clueTruncated: false,
      parsed: { raw: 'asdfg aksdjhaksjhd', contentTerms: [], confidence: 'low' },
      filterClue: ''
    })

    const backend = new HybridRecallBackend()
    const result = await backend.recallWithClue('asdfg aksdjhaksjhd', { entry: 'sidepanel' })

    expect(result.emptyKind).toBe('rejected_noise')
    expect(result.emptyKind).not.toBe('vault_empty')
    expect(understandRecallClueMock).toHaveBeenCalled()
    expect(hasAnyActiveMock).not.toHaveBeenCalled()
  })

  it('库非空 → 不短路，照常进入理解', async () => {
    hasAnyActiveMock.mockResolvedValue(true)
    getClueLlmCompleterMock.mockReturnValue(vi.fn())
    understandRecallClueMock.mockResolvedValue(proceedUnderstand('Manifest V3'))

    const backend = new HybridRecallBackend()
    await backend.recallWithClue('Manifest V3', { entry: 'sidepanel' })

    expect(understandRecallClueMock).toHaveBeenCalled()
    expect(hasAnyActiveMock).toHaveBeenCalled()
  })

  it('行为偏好会话进行中（accumulated.preferenceOperator）→ 空库不拦截', async () => {
    hasAnyActiveMock.mockResolvedValue(false)
    getClueLlmCompleterMock.mockReturnValue(vi.fn())
    understandRecallClueMock.mockResolvedValue(proceedUnderstand('换一个'))

    const backend = new HybridRecallBackend()
    await backend.recallWithClue('换一个', {
      entry: 'sidepanel',
      context: {
        accumulated: {
          raw: '我最常看的网站',
          contentTerms: [],
          confidence: 'high',
          preferenceOperator: 'most_frequent'
        }
      }
    })

    expect(understandRecallClueMock).toHaveBeenCalled()
    expect(hasAnyActiveMock).not.toHaveBeenCalled()
  })
})
