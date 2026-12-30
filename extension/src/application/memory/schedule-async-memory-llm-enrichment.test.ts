import { afterEach, describe, expect, it, vi } from 'vitest'

import {
  enqueuePendingManualExcerptTitleEnrichments,
  PENDING_MANUAL_TITLE_ENRICHMENT_SCAN_LIMIT,
  resetAsyncMemoryLlmEnrichmentQueueForTests,
  runAsyncMemoryLlmEnrichment,
  scheduleAsyncMemoryLlmEnrichment
} from '@/application/memory/schedule-async-memory-llm-enrichment'
import {
  createBookmarkMemoryItem,
  createTextExcerptMemoryItem
} from '@/core/memory/create-memory-item'
import type { MemoryItem } from '@/core/memory/memory-item'
import type { MemoryItemRepository } from '@/infrastructure/indexeddb/memory-item-repository'

vi.mock('@/application/memory/build-merged-memory-enrichment', () => ({
  buildMergedMemoryEnrichment: vi.fn()
}))

vi.mock('@/application/memory/schedule-async-memory-embedding', () => ({
  scheduleAsyncMemoryEmbedding: vi.fn()
}))

vi.mock('@/infrastructure/settings/user-settings-service', () => ({
  getUserSettings: vi.fn(async () => ({
    selectionToolbarEnabled: true,
    selectionToolbarActions: [
      { id: 'save', visible: true },
      { id: 'note', visible: true }
    ],
    aiFeaturesEnabled: true
  }))
}))

vi.mock('@/application/onboarding/cold-start-enrichment-batch-store', () => ({
  settleColdStartEnrichmentBatchItem: vi.fn(async () => null),
  pauseColdStartEnrichmentBatchForQuota: vi.fn(async () => undefined),
  clearColdStartEnrichmentBatchRemainder: vi.fn(async () => undefined),
  beginColdStartEnrichmentBatch: vi.fn(async () => null),
  readColdStartEnrichmentBatch: vi.fn(async () => null)
}))

import { buildMergedMemoryEnrichment } from '@/application/memory/build-merged-memory-enrichment'
import { scheduleAsyncMemoryEmbedding } from '@/application/memory/schedule-async-memory-embedding'
import { getUserSettings } from '@/infrastructure/settings/user-settings-service'

function createRepoMock(item: MemoryItem | null, listItems: MemoryItem[] = []) {
  const putEnrichmentClues = vi.fn(async () => undefined)
  const repo = {
    getById: vi.fn(async () => item),
    listByOwner: vi.fn(async () => listItems),
    putEnrichmentClues
  } as unknown as MemoryItemRepository
  return { repo, putEnrichmentClues }
}

const owner = {
  ownerId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  sourceLocalProfileId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
}

describe('runAsyncMemoryLlmEnrichment', () => {
  afterEach(() => {
    resetAsyncMemoryLlmEnrichmentQueueForTests()
    vi.mocked(buildMergedMemoryEnrichment).mockReset()
    vi.mocked(getUserSettings).mockResolvedValue({
      selectionToolbarEnabled: true,
      selectionToolbarActions: [
        { id: 'save', visible: true },
        { id: 'note', visible: true }
      ],
      aiFeaturesEnabled: true,
      contentExtractEnabled: false,
      linkStatusSweepEnabled: true,
      chromeBookmarkIngestEnabled: true,
      chromeBookmarkSyncEnabled: false,
      mcpReadOnlyEnabled: false,
      recallOutcomePairSoftAdjustEnabled: true,
      dualThreadLocalLearningEnabled: false,
      dualThreadContributeAggregatesEnabled: false,
      behaviorHistoryEnabled: false,
      uiLocalePreference: 'system',
      colorModePreference: 'system' as const,
      accentPreference: 'sage' as const,
      interfaceAnimationPreference: 'system' as const,
      voiceRecallOpenEnabled: true,
      captureEchoEnabled: true,
      voiceResultNotificationEnabled: true,
      selectionAutoTitleEnabled: true
    })
  })

  it('用户关闭 AI 时跳过', async () => {
    vi.mocked(getUserSettings).mockResolvedValue({
      selectionToolbarEnabled: true,
      selectionToolbarActions: [
        { id: 'save', visible: true },
        { id: 'note', visible: true }
      ],
      aiFeaturesEnabled: false,
      contentExtractEnabled: false,
      linkStatusSweepEnabled: true,
      chromeBookmarkIngestEnabled: true,
      chromeBookmarkSyncEnabled: false,
      mcpReadOnlyEnabled: false,
      recallOutcomePairSoftAdjustEnabled: true,
      dualThreadLocalLearningEnabled: false,
      dualThreadContributeAggregatesEnabled: false,
      behaviorHistoryEnabled: false,
      uiLocalePreference: 'system',
      colorModePreference: 'system' as const,
      accentPreference: 'sage' as const,
      interfaceAnimationPreference: 'system' as const,
      voiceRecallOpenEnabled: true,
      captureEchoEnabled: true,
      voiceResultNotificationEnabled: true,
      selectionAutoTitleEnabled: true
    })
    const item = createBookmarkMemoryItem({
      ownerId: 'o',
      sourceLocalProfileId: 'p',
      payload: { title: 't', url: 'https://example.com/a' },
      clues: {}
    })
    const { repo, putEnrichmentClues } = createRepoMock(item)
    await expect(runAsyncMemoryLlmEnrichment(item.id, repo)).resolves.toBe('skipped')
    expect(putEnrichmentClues).not.toHaveBeenCalled()
    expect(buildMergedMemoryEnrichment).not.toHaveBeenCalled()
  })

  it('门禁跳过时不请求 LLM', async () => {
    const item = createBookmarkMemoryItem({
      ownerId: 'o',
      sourceLocalProfileId: 'p',
      payload: { title: 'Hitler documentary BBC', url: 'https://youtube.com/watch?v=1' },
      clues: { summary: 'kept' }
    })
    const { repo, putEnrichmentClues } = createRepoMock(item)
    await expect(runAsyncMemoryLlmEnrichment(item.id, repo)).resolves.toBe('skipped')
    expect(buildMergedMemoryEnrichment).not.toHaveBeenCalled()
    expect(putEnrichmentClues).not.toHaveBeenCalled()
  })

  it('LLM 成功且有新字段时写回且保留 updatedAt', async () => {
    const item = createBookmarkMemoryItem({
      ownerId: 'o',
      sourceLocalProfileId: 'p',
      payload: {
        title: 'Why Hitler still matters - BBC',
        url: 'https://www.youtube.com/watch?v=hitler'
      }
    })
    const { repo, putEnrichmentClues } = createRepoMock(item)

    vi.mocked(buildMergedMemoryEnrichment).mockResolvedValue({
      rule: { tags: ['video'], keywords: ['video'], entities: ['Hitler'] },
      proposal: {
        keywords: ['war', 'documentary'],
        summary: 'BBC WWII video about Hitler'
      },
      merged: {
        tags: ['video'],
        keywords: ['video', 'war', 'documentary', 'Hitler'],
        entities: ['Hitler'],
        summary: 'BBC WWII video about Hitler'
      },
      path: 'rule_plus_llm'
    })

    await expect(runAsyncMemoryLlmEnrichment(item.id, repo)).resolves.toBe('written')
    expect(putEnrichmentClues).toHaveBeenCalledTimes(1)
    const written = (putEnrichmentClues.mock.calls as unknown as MemoryItem[][])[0]?.[0]
    expect(written?.updatedAt).toBe(item.updatedAt)
    expect(written?.clues.summary).toBe('BBC WWII video about Hitler')
    // Hitler 属 retired enrichment seed，落库前 scrub；保留非退役关键词
    expect(written?.clues.keywords).toEqual(expect.arrayContaining(['war', 'documentary']))
    expect(written?.clues.keywords).not.toEqual(expect.arrayContaining(['Hitler']))
  })

  it('LLM 降级时不写回', async () => {
    const item = createBookmarkMemoryItem({
      ownerId: 'o',
      sourceLocalProfileId: 'p',
      payload: { title: 'Some long enough title', url: 'https://example.com/a' }
    })
    const { repo, putEnrichmentClues } = createRepoMock(item)
    vi.mocked(buildMergedMemoryEnrichment).mockResolvedValue({
      rule: { tags: ['page'], keywords: [], entities: [] },
      proposal: null,
      merged: { tags: ['page'], keywords: [], entities: [] },
      path: 'llm_failed_degraded'
    })

    await expect(runAsyncMemoryLlmEnrichment(item.id, repo)).resolves.toBe('skipped')
    expect(putEnrichmentClues).not.toHaveBeenCalled()
  })

  it('同 URL 书签复用 donor enrichment，跳过 LLM', async () => {
    const donor = createBookmarkMemoryItem({
      ownerId: 'o',
      sourceLocalProfileId: 'p',
      payload: { title: 'Donor', url: 'https://example.com/same' },
      clues: { keywords: ['cached-kw'], entities: ['Entity'] }
    })
    const item = createBookmarkMemoryItem({
      ownerId: 'o',
      sourceLocalProfileId: 'p',
      payload: { title: 'Sibling', url: 'https://www.example.com/same/' }
    })
    const { repo, putEnrichmentClues } = createRepoMock(item, [donor, item])

    await expect(runAsyncMemoryLlmEnrichment(item.id, repo)).resolves.toBe('written')
    expect(buildMergedMemoryEnrichment).not.toHaveBeenCalled()
    expect(putEnrichmentClues).toHaveBeenCalledTimes(1)
    const written = (putEnrichmentClues.mock.calls as unknown as MemoryItem[][])[0]?.[0]
    expect(written?.clues.keywords).toEqual(expect.arrayContaining(['cached-kw']))
    expect(written?.clues.summary).toBeUndefined()
  })

  it('同域名不同 path：注入域名基座后仍请求页面 LLM', async () => {
    const donor = createBookmarkMemoryItem({
      ownerId: 'o',
      sourceLocalProfileId: 'p',
      payload: { title: 'About', url: 'https://github.com/about' },
      clues: {
        tags: ['code', 'page'],
        keywords: ['about-page-only'],
        entities: ['GitHub']
      }
    })
    const item = createBookmarkMemoryItem({
      ownerId: 'o',
      sourceLocalProfileId: 'p',
      payload: { title: 'Pricing seats', url: 'https://github.com/pricing' }
    })
    const { repo, putEnrichmentClues } = createRepoMock(item, [donor, item])

    vi.mocked(buildMergedMemoryEnrichment).mockResolvedValue({
      rule: { tags: ['page'], keywords: [], entities: [] },
      proposal: { keywords: ['pricing', 'seats'], summary: 'GitHub pricing page' },
      merged: {
        tags: ['code', 'page'],
        keywords: ['pricing', 'seats'],
        entities: ['GitHub'],
        summary: 'GitHub pricing page'
      },
      path: 'rule_plus_llm'
    })

    await expect(runAsyncMemoryLlmEnrichment(item.id, repo)).resolves.toBe('written')
    expect(buildMergedMemoryEnrichment).toHaveBeenCalledTimes(1)
    const call = vi.mocked(buildMergedMemoryEnrichment).mock.calls[0]?.[0]
    expect(call?.existing?.entities).toEqual(expect.arrayContaining(['GitHub']))
    expect(call?.existing?.tags).toEqual(expect.arrayContaining(['code', 'page']))
    // 页面级 keywords 不得从 donor 整包灌入 existing
    expect(call?.existing?.keywords ?? []).not.toContain('about-page-only')
    expect(putEnrichmentClues).toHaveBeenCalledTimes(1)
  })

  it('配额耗尽时熔断：后续直接跳过且不再请求', async () => {
    const item = createBookmarkMemoryItem({
      ownerId: 'o',
      sourceLocalProfileId: 'p',
      payload: { title: 'Some long enough title for gate', url: 'https://example.com/a' }
    })
    const { repo, putEnrichmentClues } = createRepoMock(item)
    vi.mocked(buildMergedMemoryEnrichment).mockResolvedValue({
      rule: { tags: ['page'], keywords: [], entities: [] },
      proposal: null,
      merged: { tags: ['page'], keywords: [], entities: [] },
      path: 'quota_exceeded'
    })

    await expect(runAsyncMemoryLlmEnrichment(item.id, repo)).resolves.toBe('failed')
    expect(putEnrichmentClues).not.toHaveBeenCalled()

    vi.mocked(buildMergedMemoryEnrichment).mockClear()
    await expect(runAsyncMemoryLlmEnrichment(item.id, repo)).resolves.toBe('skipped')
    expect(buildMergedMemoryEnrichment).not.toHaveBeenCalled()
  })
})

describe('scheduleAsyncMemoryLlmEnrichment', () => {
  afterEach(() => {
    resetAsyncMemoryLlmEnrichmentQueueForTests()
  })

  it('空 id 不入队', () => {
    expect(() => scheduleAsyncMemoryLlmEnrichment('  ')).not.toThrow()
  })

  it('配额熔断后新 schedule 会解除熔断并再跑', async () => {
    const item = createBookmarkMemoryItem({
      ownerId: 'o',
      sourceLocalProfileId: 'p',
      payload: { title: 'Some long enough title for gate', url: 'https://example.com/b' }
    })
    const { repo } = createRepoMock(item)

    vi.mocked(buildMergedMemoryEnrichment).mockResolvedValueOnce({
      rule: { tags: ['page'], keywords: [], entities: [] },
      proposal: null,
      merged: { tags: ['page'], keywords: [], entities: [] },
      path: 'quota_exceeded'
    })
    await expect(runAsyncMemoryLlmEnrichment(item.id, repo)).resolves.toBe('failed')

    vi.mocked(buildMergedMemoryEnrichment).mockResolvedValue({
      rule: { tags: ['page'], keywords: ['x'], entities: [] },
      proposal: { keywords: ['x'], summary: 'ok' },
      merged: {
        tags: ['page'],
        keywords: ['x'],
        entities: [],
        summary: 'ok'
      },
      path: 'rule_plus_llm'
    })

    // schedule 应解除熔断；直接再跑一次模拟入队后执行
    scheduleAsyncMemoryLlmEnrichment(item.id)
    await expect(runAsyncMemoryLlmEnrichment(item.id, repo)).resolves.toBe('written')
  })
})

describe('手动摘录命题标题写回', () => {
  afterEach(() => {
    resetAsyncMemoryLlmEnrichmentQueueForTests()
    vi.mocked(buildMergedMemoryEnrichment).mockReset()
    vi.mocked(scheduleAsyncMemoryEmbedding).mockClear()
  })

  it('derived 写入提议标题并置 llm，force 重排 embedding', async () => {
    const item = createTextExcerptMemoryItem({
      ...owner,
      payload: {
        selectedText: 'Ultrasound imaging turns sound echoes into tissue maps',
        pageTitle: ''
      },
      clues: {
        title: 'Ultrasound imaging turns sound echoes into tissue maps',
        titleSource: 'derived'
      },
      captureEntry: 'manual'
    })
    const { repo, putEnrichmentClues } = createRepoMock(item)
    vi.mocked(buildMergedMemoryEnrichment).mockResolvedValue({
      rule: { tags: [], keywords: [], entities: [] },
      proposal: {
        title: 'B 超成像：从声波反射到二维组织图像',
        summary: 'hook'
      },
      merged: {
        tags: [],
        keywords: [],
        entities: [],
        summary: 'hook',
        title: 'B 超成像：从声波反射到二维组织图像'
      },
      path: 'rule_plus_llm'
    })

    await expect(runAsyncMemoryLlmEnrichment(item.id, repo)).resolves.toBe('written')
    const written = (putEnrichmentClues.mock.calls as unknown as MemoryItem[][])[0]?.[0]
    expect(written?.clues.title).toBe('B 超成像：从声波反射到二维组织图像')
    expect(written?.clues.titleSource).toBe('llm')
    expect(written?.updatedAt).toBe(item.updatedAt)
    expect(scheduleAsyncMemoryEmbedding).toHaveBeenCalledWith(item.id, { force: true })
    expect(vi.mocked(buildMergedMemoryEnrichment).mock.calls[0]?.[0]?.wantTitle).toBe(true)
  })

  it('titleSource=user 时丢弃提议标题，其余字段照常合并', async () => {
    const item = createTextExcerptMemoryItem({
      ...owner,
      payload: { selectedText: 'Body text long enough for gate', pageTitle: '' },
      clues: { title: 'User locked', titleSource: 'user' },
      captureEntry: 'manual'
    })
    const { repo, putEnrichmentClues } = createRepoMock(item)
    vi.mocked(buildMergedMemoryEnrichment).mockResolvedValue({
      rule: { tags: [], keywords: [], entities: [] },
      proposal: { title: 'Should not apply', keywords: ['keep'], summary: 's' },
      merged: {
        tags: [],
        keywords: ['keep'],
        entities: [],
        summary: 's',
        title: 'Should not apply'
      },
      path: 'rule_plus_llm'
    })

    await expect(runAsyncMemoryLlmEnrichment(item.id, repo)).resolves.toBe('written')
    const written = (putEnrichmentClues.mock.calls as unknown as MemoryItem[][])[0]?.[0]
    expect(written?.clues.title).toBe('User locked')
    expect(written?.clues.titleSource).toBe('user')
    expect(written?.clues.summary).toBe('s')
    expect(written?.clues.keywords).toEqual(['keep'])
    // summary/keywords 写回亦须 force（titleWritten=false）
    expect(scheduleAsyncMemoryEmbedding).toHaveBeenCalledWith(item.id, { force: true })
  })

  it('提议等于派生原文 → 保持 derived 不写 llm', async () => {
    const derived = 'Same derived title line for comparison'
    const item = createTextExcerptMemoryItem({
      ...owner,
      payload: { selectedText: `${derived}\nmore body`, pageTitle: '' },
      clues: { title: derived, titleSource: 'derived', summary: 'already' },
      captureEntry: 'manual'
    })
    const { repo, putEnrichmentClues } = createRepoMock(item)
    vi.mocked(buildMergedMemoryEnrichment).mockResolvedValue({
      rule: { tags: [], keywords: [], entities: [] },
      proposal: { title: derived, keywords: ['kw'] },
      merged: { tags: [], keywords: ['kw'], entities: [], title: derived },
      path: 'rule_plus_llm'
    })

    await expect(runAsyncMemoryLlmEnrichment(item.id, repo)).resolves.toBe('written')
    const written = (putEnrichmentClues.mock.calls as unknown as MemoryItem[][])[0]?.[0]
    expect(written?.clues.title).toBe(derived)
    expect(written?.clues.titleSource).toBe('derived')
    expect(written?.clues.keywords).toEqual(['kw'])
    // keywords 参与 embedding 文本 → 须 force 重算（titleWritten=false）
    expect(scheduleAsyncMemoryEmbedding).toHaveBeenCalledWith(item.id, { force: true })
  })

  it('forces embedding recompute when enrichment writes summary/keywords/tags/entities without title change', async () => {
    const item = createTextExcerptMemoryItem({
      ...owner,
      payload: { selectedText: 'Body long enough for enrichment non-title write', pageTitle: 'P' },
      clues: { title: 'Locked user title', titleSource: 'user' },
      captureEntry: 'manual'
    })
    const { repo } = createRepoMock(item)
    vi.mocked(buildMergedMemoryEnrichment).mockResolvedValue({
      rule: { tags: ['t1'], keywords: ['k1'], entities: ['e1'] },
      proposal: { summary: 'new summary', keywords: ['k1'], tags: ['t1'], entities: ['e1'] },
      merged: {
        tags: ['t1'],
        keywords: ['k1'],
        entities: ['e1'],
        summary: 'new summary'
      },
      path: 'rule_plus_llm'
    })

    await expect(runAsyncMemoryLlmEnrichment(item.id, repo)).resolves.toBe('written')
    expect(scheduleAsyncMemoryEmbedding).toHaveBeenCalledTimes(1)
    expect(scheduleAsyncMemoryEmbedding).toHaveBeenCalledWith(item.id, { force: true })
  })

  it('enrichment 期间 embedding 写入后 re-get 不丢向量', async () => {
    const base = createTextExcerptMemoryItem({
      ...owner,
      payload: { selectedText: 'Body for race with embedding vector', pageTitle: '' },
      clues: { title: 'Body for race with embedding vector', titleSource: 'derived' },
      captureEntry: 'manual'
    })
    const withEmbedding: MemoryItem = {
      ...base,
      clues: {
        ...base.clues,
        embedding: [0.1, 0.2, 0.3],
        embeddingModel: '@cf/baai/bge-m3',
        embeddingDim: 3
      }
    }
    const putEnrichmentClues = vi.fn(async () => undefined)
    let getCount = 0
    const repo = {
      getById: vi.fn(async () => {
        getCount += 1
        // 首次门禁读 base；写回前 re-get 得 withEmbedding
        return getCount === 1 ? base : withEmbedding
      }),
      listByOwner: vi.fn(async () => []),
      putEnrichmentClues
    } as unknown as MemoryItemRepository

    vi.mocked(buildMergedMemoryEnrichment).mockResolvedValue({
      rule: { tags: [], keywords: [], entities: [] },
      proposal: { title: 'Race: embedding preserved', summary: 's' },
      merged: {
        tags: [],
        keywords: [],
        entities: [],
        summary: 's',
        title: 'Race: embedding preserved'
      },
      path: 'rule_plus_llm'
    })

    await expect(runAsyncMemoryLlmEnrichment(base.id, repo)).resolves.toBe('written')
    const written = (putEnrichmentClues.mock.calls as unknown as MemoryItem[][])[0]?.[0]
    expect(written?.clues.embedding).toEqual([0.1, 0.2, 0.3])
    expect(written?.clues.title).toBe('Race: embedding preserved')
    expect(written?.clues.titleSource).toBe('llm')
  })

  it('enrichment 期间用户改标题后提议标题不覆盖', async () => {
    const base = createTextExcerptMemoryItem({
      ...owner,
      payload: { selectedText: 'Body while user edits title field', pageTitle: '' },
      clues: { title: 'Body while user edits title field', titleSource: 'derived' },
      captureEntry: 'manual'
    })
    const userLocked: MemoryItem = {
      ...base,
      clues: { ...base.clues, title: 'Edited by user', titleSource: 'user' }
    }
    const putEnrichmentClues = vi.fn(async () => undefined)
    let getCount = 0
    const repo = {
      getById: vi.fn(async () => {
        getCount += 1
        return getCount === 1 ? base : userLocked
      }),
      listByOwner: vi.fn(async () => []),
      putEnrichmentClues
    } as unknown as MemoryItemRepository

    vi.mocked(buildMergedMemoryEnrichment).mockResolvedValue({
      rule: { tags: [], keywords: [], entities: [] },
      proposal: { title: 'LLM wants overwrite', keywords: ['k'] },
      merged: {
        tags: [],
        keywords: ['k'],
        entities: [],
        title: 'LLM wants overwrite'
      },
      path: 'rule_plus_llm'
    })

    await expect(runAsyncMemoryLlmEnrichment(base.id, repo)).resolves.toBe('written')
    const written = (putEnrichmentClues.mock.calls as unknown as MemoryItem[][])[0]?.[0]
    expect(written?.clues.title).toBe('Edited by user')
    expect(written?.clues.titleSource).toBe('user')
    expect(written?.clues.keywords).toEqual(['k'])
  })
})

describe('enqueuePendingManualExcerptTitleEnrichments', () => {
  afterEach(() => {
    resetAsyncMemoryLlmEnrichmentQueueForTests()
  })

  it('上限 20 且只扫手动待生成', async () => {
    const pending = Array.from({ length: 25 }, (_, index) =>
      createTextExcerptMemoryItem({
        ...owner,
        payload: {
          selectedText: `Pending manual excerpt body number ${index} with signal`,
          pageTitle: ''
        },
        clues: {
          title: `Pending manual excerpt body number ${index}`,
          titleSource: 'derived'
        },
        captureEntry: 'manual'
      })
    )
    const selection = createTextExcerptMemoryItem({
      ...owner,
      payload: {
        selectedText: 'Selection should not enqueue for title',
        pageTitle: 'P',
        sourceUrl: 'https://example.com/s'
      },
      captureEntry: 'selection_toolbar'
    })
    const userLocked = createTextExcerptMemoryItem({
      ...owner,
      payload: { selectedText: 'User already locked title body text', pageTitle: '' },
      clues: { title: 'Locked', titleSource: 'user' },
      captureEntry: 'manual'
    })
    const repo = {
      getById: vi.fn(),
      listByOwner: vi.fn(async () => [...pending, selection, userLocked]),
      putEnrichmentClues: vi.fn()
    } as unknown as MemoryItemRepository

    const result = await enqueuePendingManualExcerptTitleEnrichments(repo)
    expect(result.enqueued).toBe(PENDING_MANUAL_TITLE_ENRICHMENT_SCAN_LIMIT)
    expect(result.scanned).toBe(pending.length + 2)
  })
})
