/**
 * Gate A+ 库内强词面豁免：how-to 误路由为 question 且槽位被掏空时，
 * 不得掉进 missing_topic 吞卡；须出卡或诚实检索空。
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { createBookmarkMemoryItem } from '@/core/memory/create-memory-item'
import { setReplyLocaleCatalogForTests, setUiLocaleCatalogForTests } from '@/infrastructure/i18n/t'
import enMessages from '../../../../public/_locales/en/messages.json'
import zhMessages from '../../../../public/_locales/zh_CN/messages.json'

const OWNER_ID = '11111111-1111-4111-8111-111111111111'
const PROFILE_ID = '22222222-2222-4222-8222-222222222222'
const SLACK_CLUE = 'Slack怎么设状态暂停通知'

const {
  understandRecallClueMock,
  getClueLlmCompleterMock,
  getClueLlmCompleterDetailedMock,
  hasAnyActiveMock,
  listAllActiveMock,
  listForKeywordRecallMock,
  readBrowserOnlineMock
} = vi.hoisted(() => ({
  understandRecallClueMock: vi.fn(),
  getClueLlmCompleterMock: vi.fn(),
  getClueLlmCompleterDetailedMock: vi.fn(),
  hasAnyActiveMock: vi.fn(),
  listAllActiveMock: vi.fn(),
  listForKeywordRecallMock: vi.fn(),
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
    listAllActive: listAllActiveMock,
    listForKeywordRecall: listForKeywordRecallMock,
    list: vi.fn(async () => [])
  }
}))

vi.mock('@/infrastructure/identity/worker-api-access-token', () => ({
  getWorkerApiAccessToken: vi.fn(async () => null)
}))

vi.mock('@/application/recall/apply-recall-context', () => ({
  applyPageContextToMatches: vi.fn((matches: unknown[]) => matches),
  applyStoredOutcomePairsToMatches: vi.fn(async (matches: unknown[]) => matches)
}))

import { HybridRecallBackend } from '@/application/recall/backends/hybrid-recall-backend'

const slackHowTo = createBookmarkMemoryItem({
  ownerId: OWNER_ID,
  sourceLocalProfileId: PROFILE_ID,
  payload: {
    title: 'How to set a status and pause notifications',
    url: 'https://slack.com/help/articles/201527484-Set-a-status-and-pause-notifications',
    domain: 'slack.com',
    chromeBookmarkId: '1'
  }
})

describe('HybridRecallBackend · Gate A+ vault-hit + 空槽打捞', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    setUiLocaleCatalogForTests('en', enMessages as never)
    setReplyLocaleCatalogForTests('zh_CN', zhMessages as never)
    readBrowserOnlineMock.mockReturnValue(true)
    hasAnyActiveMock.mockResolvedValue(true)
    getClueLlmCompleterMock.mockReturnValue(null)
    getClueLlmCompleterDetailedMock.mockReturnValue(null)
    listAllActiveMock.mockResolvedValue([slackHowTo])
    listForKeywordRecallMock.mockResolvedValue({ items: [slackHowTo], source: 'scan' as const })
  })

  it('question + 掏空 contentTerms + 库内 Slack 强匹配 → 出卡，非 missing_topic', async () => {
    understandRecallClueMock.mockResolvedValue({
      disposition: 'proceed',
      rejectReason: null,
      mode: 'semantic',
      source: 'llm',
      clueTruncated: false,
      parsed: {
        raw: SLACK_CLUE,
        contentTerms: [],
        confidence: 'low',
        intent: 'question',
        assistantReply:
          'In Slack, you can set a status and pause notifications from your profile menu.'
      },
      filterClue: ''
    })

    const backend = new HybridRecallBackend()
    const result = await backend.recallWithClue(SLACK_CLUE, { entry: 'sidepanel' })

    expect(result.emptyKind).not.toBe('missing_topic')
    expect(result.emptyKind).not.toBe('chitchat')
    expect(result.outcome === 'top_pick' || result.outcome === 'need_a_clue').toBe(true)
    const ids = [
      ...(result.topPick ? [result.topPick.item.id] : []),
      ...result.alsoPossible.map(match => match.item.id)
    ]
    expect(ids).toContain(slackHowTo.id)
    expect(result.totalRankedCount).toBeGreaterThanOrEqual(1)
    expect(result.pipelineTiming?.nonRecallGate).toBe('bypass_vault_hit')
    expect(result.pipelineTiming?.topicTermsSalvaged).toBe(true)
    expect((result.pipelineTiming?.retrievalTermCount ?? 0) > 0).toBe(true)
  })

  it('真 vague question 无库命中 → 仍走非召回短路，不误打捞出卡', async () => {
    listAllActiveMock.mockResolvedValue([])
    understandRecallClueMock.mockResolvedValue({
      disposition: 'proceed',
      rejectReason: null,
      mode: 'semantic',
      source: 'llm',
      clueTruncated: false,
      parsed: {
        raw: '那个东西',
        contentTerms: [],
        confidence: 'low',
        intent: 'question',
        assistantReply: '可以再具体一点——主题或名字都行。'
      },
      filterClue: ''
    })

    const backend = new HybridRecallBackend()
    const result = await backend.recallWithClue('那个东西', { entry: 'sidepanel' })

    expect(result.emptyKind).toBe('chitchat')
    expect(result.topPick).toBeNull()
    expect(result.alsoPossible).toEqual([])
    expect(listForKeywordRecallMock).not.toHaveBeenCalled()
  })
})
