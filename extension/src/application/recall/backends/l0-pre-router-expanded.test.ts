/**
 * L0 扩集：寒暄 / 身份 / 操作；误杀护栏；变体轮换；空库/离线零 LLM。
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
import { buildIdentityCannedReply } from '@/core/recall/l0-pre-router/build-l0-canned-replies'
import { buildCrisisSupportReply } from '@/core/recall/l0-pre-router/build-crisis-support-reply'
import { listL0ActionExits } from '@/core/recall/l0-pre-router/build-l0-canned-replies'
import { resetL0VariantCountersForTests } from '@/core/recall/l0-pre-router/l0-variant-picker'
import { setUiLocaleCatalogForTests } from '@/infrastructure/i18n/t'
import enMessages from '../../../../public/_locales/en/messages.json'
import zhMessages from '../../../../public/_locales/zh_CN/messages.json'

describe('HybridRecallBackend · L0 扩集', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    resetL0VariantCountersForTests()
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

  it('寒暄中英各两例：零 LLM + 空库/离线成立', async () => {
    const completer = vi.fn()
    getClueLlmCompleterMock.mockReturnValue(completer)
    const backend = new HybridRecallBackend()

    hasAnyActiveMock.mockResolvedValue(false)
    const zh = await backend.recallWithClue('你好', { entry: 'sidepanel' })
    expect(zh.emptyKind).toBe('chitchat')
    expect(zh.assistantReply).toBeTruthy()
    expect(understandRecallClueMock).not.toHaveBeenCalled()
    expect(completer).not.toHaveBeenCalled()

    readBrowserOnlineMock.mockReturnValue(false)
    hasAnyActiveMock.mockResolvedValue(true)
    const en = await backend.recallWithClue('thanks', { entry: 'sidepanel' })
    expect(en.emptyKind).toBe('chitchat')
    expect(en.assistantReply).toMatch(/find|saved|clue/i)
    expect(completer).not.toHaveBeenCalled()

    setUiLocaleCatalogForTests('zh_CN', zhMessages as never)
    readBrowserOnlineMock.mockReturnValue(true)
    const zh2 = await backend.recallWithClue('拜拜', { entry: 'sidepanel' })
    expect(zh2.assistantReply).toMatch(/找|线索|细节/)
    expect(completer).not.toHaveBeenCalled()

    const en2 = await backend.recallWithClue('hello', { entry: 'sidepanel' })
    expect(en2.emptyKind).toBe('chitchat')
  })

  it('身份中英各两例：零 LLM + 单版本文案', async () => {
    const completer = vi.fn()
    getClueLlmCompleterMock.mockReturnValue(completer)
    const backend = new HybridRecallBackend()

    setUiLocaleCatalogForTests('zh_CN', zhMessages as never)
    const a = await backend.recallWithClue('你是谁', { entry: 'sidepanel' })
    const b = await backend.recallWithClue('你能干什么', { entry: 'sidepanel' })
    expect(a.assistantReply).toContain('Yiveno')
    expect(a.assistantReply).not.toContain('奇忆')
    expect(b.assistantReply).toBe(a.assistantReply)
    expect(completer).not.toHaveBeenCalled()

    setUiLocaleCatalogForTests('en', enMessages as never)
    const c = await backend.recallWithClue('who are you', { entry: 'sidepanel' })
    const d = await backend.recallWithClue('what can you do', { entry: 'sidepanel' })
    expect(c.assistantReply).toContain('Yiveno')
    expect(d.assistantReply).toBe(c.assistantReply)
    expect(c.assistantReply).toMatch(/model may change|may change/i)
  })

  it('自我介绍整句中英：零 LLM + 身份 canned', async () => {
    const completer = vi.fn()
    getClueLlmCompleterMock.mockReturnValue(completer)
    const backend = new HybridRecallBackend()

    setUiLocaleCatalogForTests('zh_CN', zhMessages as never)
    const zhIntro = await backend.recallWithClue('介绍下自己', { entry: 'sidepanel' })
    expect(zhIntro.emptyKind).toBe('chitchat')
    expect(zhIntro.assistantReply).toContain('Yiveno')
    expect(zhIntro.assistantReply).not.toContain('奇忆')
    expect(completer).not.toHaveBeenCalled()
    expect(understandRecallClueMock).not.toHaveBeenCalled()

    setUiLocaleCatalogForTests('en', enMessages as never)
    const enIntro = await backend.recallWithClue('introduce yourself', { entry: 'sidepanel' })
    expect(enIntro.emptyKind).toBe('chitchat')
    expect(enIntro.assistantReply).toContain('Yiveno')
    expect(completer).not.toHaveBeenCalled()
  })

  it('操作类：出口存在 + 删除绝不删 + 零 LLM', async () => {
    expect(listL0ActionExits()).toEqual([
      'settings',
      'export',
      'billing',
      'vault',
      'delete_refused'
    ])
    const completer = vi.fn()
    getClueLlmCompleterMock.mockReturnValue(completer)
    const backend = new HybridRecallBackend()

    setUiLocaleCatalogForTests('zh_CN', zhMessages as never)
    const settings = await backend.recallWithClue('改设置', { entry: 'sidepanel' })
    expect(settings.assistantReply).toMatch(/设置/)
    const del = await backend.recallWithClue('清空库', { entry: 'sidepanel' })
    expect(del.assistantReply).toMatch(/不会在这里删|重点本/)

    setUiLocaleCatalogForTests('en', enMessages as never)
    const exp = await backend.recallWithClue('export', { entry: 'sidepanel' })
    expect(exp.assistantReply).toMatch(/Settings|Data|export/i)
    const pro = await backend.recallWithClue('upgrade pro', { entry: 'sidepanel' })
    expect(pro.assistantReply).toMatch(/Pro|Settings/i)
    expect(completer).not.toHaveBeenCalled()
  })

  it('混合检索句三例不触发 L0', async () => {
    understandRecallClueMock.mockResolvedValue({
      disposition: 'proceed',
      rejectReason: null,
      mode: 'lexical',
      source: 'rules',
      clueTruncated: false,
      parsed: {
        raw: 'x',
        contentTerms: ['ai'],
        confidence: 'high',
        objectTypes: ['article']
      },
      filterClue: 'ai'
    })
    const backend = new HybridRecallBackend()
    const mixed = [
      '你是什么大模型顺便找我昨天存的 AI 文章',
      '找你好那篇文章',
      '导出功能那篇摘录',
      '找介绍下自己那篇文章'
    ]
    for (const clue of mixed) {
      const result = await backend.recallWithClue(clue, { entry: 'sidepanel' })
      expect(result.emptyKind).not.toBe('chitchat')
      expect(result.emptyKind).not.toBe('crisis_support')
      expect(understandRecallClueMock).toHaveBeenCalled()
    }
  })

  it('变体轮换：连续三次寒暄无相邻重复', async () => {
    resetL0VariantCountersForTests()
    const backend = new HybridRecallBackend()
    const replies: string[] = []
    for (const clue of ['你好', '谢谢', '拜拜']) {
      const result = await backend.recallWithClue(clue, { entry: 'sidepanel' })
      replies.push(result.assistantReply ?? '')
    }
    expect(replies[0]).not.toBe(replies[1])
    expect(replies[1]).not.toBe(replies[2])
  })

  it('每条 canned 含出口；身份与危机单版本', async () => {
    const tEn = (key: string) =>
      (enMessages as Record<string, { message: string }>)[key]?.message ?? key
    const identity = buildIdentityCannedReply(tEn as never)
    expect(identity).toMatch(/find|saved/i)
    const identity2 = buildIdentityCannedReply(tEn as never)
    expect(identity2).toBe(identity)

    const crisis = buildCrisisSupportReply(tEn as never)
    const crisis2 = buildCrisisSupportReply(tEn as never)
    expect(crisis).toBe(crisis2)
    expect(crisis).toContain('988')

    const backend = new HybridRecallBackend()
    for (const clue of ['settings', 'export all', 'vault', '清空库']) {
      const result = await backend.recallWithClue(clue, { entry: 'sidepanel' })
      expect(result.assistantReply).toBeTruthy()
      // 出口：设置/导出/Vault·重点本/找 或不在此删
      expect(result.assistantReply).toMatch(
        /Settings|Data|Vault|find|don't delete|设置|数据|重点本|找|不会在这里删/i
      )
    }
  })
})
