import { beforeEach, describe, expect, it, vi } from 'vitest'

const {
  requestGettingStartedClueSamplesMock,
  getUserSettingsMock,
  readGsClueSamplesCacheMock,
  writeGsClueSamplesCacheMock,
  getWorkerApiAccessTokenMock,
  ensureTrialTokenMock
} = vi.hoisted(() => ({
  requestGettingStartedClueSamplesMock: vi.fn(),
  getUserSettingsMock: vi.fn(),
  readGsClueSamplesCacheMock: vi.fn(),
  writeGsClueSamplesCacheMock: vi.fn(),
  getWorkerApiAccessTokenMock: vi.fn(),
  ensureTrialTokenMock: vi.fn()
}))

vi.mock('@/infrastructure/ai/gs-clue-samples-api-client', () => ({
  requestGettingStartedClueSamples: requestGettingStartedClueSamplesMock
}))

vi.mock('@/infrastructure/settings/user-settings-service', () => ({
  getUserSettings: getUserSettingsMock
}))

vi.mock('@/infrastructure/identity/worker-api-access-token', () => ({
  getWorkerApiAccessToken: getWorkerApiAccessTokenMock
}))

vi.mock('@/infrastructure/auth/ensure-trial-token', () => ({
  ensureTrialToken: ensureTrialTokenMock
}))

vi.mock('@/infrastructure/storage/gs-clue-samples-storage', async () => {
  const actual = await vi.importActual<
    typeof import('@/infrastructure/storage/gs-clue-samples-storage')
  >('@/infrastructure/storage/gs-clue-samples-storage')
  return {
    ...actual,
    readGsClueSamplesCache: readGsClueSamplesCacheMock,
    writeGsClueSamplesCache: writeGsClueSamplesCacheMock
  }
})

vi.mock('@/infrastructure/i18n/t', () => ({
  t: (key: string, substitutions?: string | string[]) => {
    const title = Array.isArray(substitutions) ? substitutions[0] : substitutions
    switch (key) {
      case 'getting_started_sample_clue_article_about':
        return `That article about ${title ?? ''}`
      case 'getting_started_sample_clue_saved_about':
        return `Something I saved about ${title ?? ''}`
      case 'getting_started_sample_clue_wanted_to_read':
        return `Something I wanted to read about ${title ?? ''}`
      case 'getting_started_sample_clue_fallback':
        return 'something I bookmarked'
      default:
        return key
    }
  }
}))

import { generateGettingStartedClueSamples } from '@/application/onboarding/generate-getting-started-clue-samples'
import type { BookmarkVaultIndexNode } from '@/core/memory/bookmark-vault-index'

function bookmark(
  partial: Partial<BookmarkVaultIndexNode> & { chromeId: string; title: string }
): BookmarkVaultIndexNode {
  return {
    parentId: null,
    kind: 'bookmark',
    hasNote: false,
    childIds: [],
    ...partial
  }
}

describe('generateGettingStartedClueSamples', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    readGsClueSamplesCacheMock.mockResolvedValue(null)
    writeGsClueSamplesCacheMock.mockResolvedValue(undefined)
    getUserSettingsMock.mockResolvedValue({ aiFeaturesEnabled: true })
    getWorkerApiAccessTokenMock.mockResolvedValue('ytt_test_bearer')
    ensureTrialTokenMock.mockResolvedValue({
      status: 'ready',
      note: 'already',
      session: { installId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa' }
    })
  })

  it('缓存命中不二次请求 LLM', async () => {
    readGsClueSamplesCacheMock.mockResolvedValue({
      cacheKey: 'c1|hello|https://x.test',
      title: 'Hello',
      url: 'https://x.test',
      clues: ['a', 'b', 'c', 'd'],
      origin: 'llm'
    })
    const result = await generateGettingStartedClueSamples({
      nodes: [
        bookmark({
          chromeId: 'c1',
          title: 'Hello',
          url: 'https://x.test',
          savedAt: '2026-09-14T00:00:00.000Z'
        })
      ],
      fallbackClue: 'fallback'
    })
    expect(result?.fromCache).toBe(true)
    expect(result?.origin).toBe('llm')
    expect(requestGettingStartedClueSamplesMock).not.toHaveBeenCalled()
  })

  it('关 AI → 模板回退且不打网、不写缓存（开 AI 后仍可一次 LLM）', async () => {
    getUserSettingsMock.mockResolvedValue({ aiFeaturesEnabled: false })
    const result = await generateGettingStartedClueSamples({
      nodes: [
        bookmark({
          chromeId: 'c1',
          title: 'Cloud retention policy',
          url: 'https://x.test',
          savedAt: '2026-09-14T00:00:00.000Z'
        })
      ],
      fallbackClue: 'fallback'
    })
    expect(requestGettingStartedClueSamplesMock).not.toHaveBeenCalled()
    expect(result?.origin).toBe('template')
    expect(result?.clues[0]).toContain('Cloud retention policy')
    expect(writeGsClueSamplesCacheMock).not.toHaveBeenCalled()
  })

  it('LLM 失败 → 模板回退并写缓存（防二次烧配额）', async () => {
    requestGettingStartedClueSamplesMock.mockRejectedValue(new Error('quota_exceeded'))
    const result = await generateGettingStartedClueSamples({
      nodes: [
        bookmark({
          chromeId: 'c1',
          title: 'RACI spring ops',
          url: 'https://x.test',
          savedAt: '2026-09-14T00:00:00.000Z'
        })
      ],
      fallbackClue: 'fallback'
    })
    expect(result?.origin).toBe('template')
    expect(result?.clues.length).toBeGreaterThan(0)
    expect(writeGsClueSamplesCacheMock).toHaveBeenCalled()
  })

  it('P1-07：deviceAuth/试用 403·缺凭证 → 模板回退但不写缓存（可重试）', async () => {
    requestGettingStartedClueSamplesMock.mockRejectedValue(new Error('trial_token_not_allowed'))
    const result = await generateGettingStartedClueSamples({
      nodes: [
        bookmark({
          chromeId: 'c1',
          title: 'Auth race bookmark',
          url: 'https://x.test',
          savedAt: '2026-09-14T00:00:00.000Z'
        })
      ],
      fallbackClue: 'fallback'
    })
    expect(result?.origin).toBe('template')
    expect(result?.clues.length).toBeGreaterThan(0)
    expect(writeGsClueSamplesCacheMock).not.toHaveBeenCalled()
  })

  it('不上传附注作 description', async () => {
    requestGettingStartedClueSamplesMock.mockResolvedValue({
      clues: ['a long enough oral clue one', 'two', 'three', 'four'],
      model: 'test'
    })
    await generateGettingStartedClueSamples({
      nodes: [
        bookmark({
          chromeId: 'c1',
          title: 'Hello',
          url: 'https://x.test',
          note: 'private note must not leave device',
          savedAt: '2026-09-14T00:00:00.000Z'
        })
      ],
      fallbackClue: 'fallback'
    })
    expect(requestGettingStartedClueSamplesMock).toHaveBeenCalledWith({
      title: 'Hello',
      url: 'https://x.test'
    })
  })
})
