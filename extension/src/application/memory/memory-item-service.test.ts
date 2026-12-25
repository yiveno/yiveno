import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/application/memory/schedule-async-memory-llm-enrichment', () => ({
  scheduleAsyncMemoryLlmEnrichment: vi.fn()
}))

vi.mock('@/application/memory/schedule-async-memory-embedding', () => ({
  scheduleAsyncMemoryEmbedding: vi.fn()
}))

vi.mock('@/application/memory/build-excerpt-media-pending-refs', () => ({
  buildExcerptMediaPendingRefs: vi.fn()
}))

vi.mock('@/application/memory/excerpt-media-queue', () => ({
  kickExcerptMediaQueue: vi.fn()
}))

vi.mock('@/infrastructure/storage/excerpt-media-repair-inventory-cache', () => ({
  clearExcerptMediaRepairInventoryCache: vi.fn(async () => undefined)
}))

vi.mock('@/infrastructure/sync/memory-cloud-sync-trigger', () => ({
  scheduleDebouncedExcerptCloudSync: vi.fn()
}))

vi.mock('@/infrastructure/indexeddb/memory-item-repository', () => ({
  memoryItemRepository: {
    createBookmark: vi.fn(),
    createTextExcerpt: vi.fn(),
    upsertBookmarkFromChrome: vi.fn(),
    getByChromeBookmarkId: vi.fn(),
    getById: vi.fn(),
    listByOwner: vi.fn(),
    listAllActiveByOwner: vi.fn(),
    hasAnyActiveByOwner: vi.fn(),
    listAutoExtractExcerpts: vi.fn(),
    countActiveByOwner: vi.fn(),
    getManyByIds: vi.fn(),
    updateNote: vi.fn(),
    updateTitle: vi.fn(),
    softDelete: vi.fn()
  }
}))

vi.mock('@/application/memory/note-timeline-service', () => ({
  attachCaptureNote: vi.fn(async () => null),
  appendNoteEntry: vi.fn(async () => null),
  updateNoteEntryBody: vi.fn(async () => null),
  deleteNoteEntry: vi.fn(async () => null),
  listAliveNotesForMemoryItem: vi.fn(async () => [])
}))

vi.mock('@/infrastructure/indexeddb/keyword-index-repository', () => ({
  keywordIndexRepository: {
    lookupCandidateIds: vi.fn(),
    lookupCandidateIdsByTokens: vi.fn()
  }
}))

import { buildExcerptMediaPendingRefs } from '@/application/memory/build-excerpt-media-pending-refs'
import { kickExcerptMediaQueue } from '@/application/memory/excerpt-media-queue'
import { clearExcerptMediaRepairInventoryCache } from '@/infrastructure/storage/excerpt-media-repair-inventory-cache'
import { MemoryItemService } from '@/application/memory/memory-item-service'
import { scheduleAsyncMemoryEmbedding } from '@/application/memory/schedule-async-memory-embedding'
import { scheduleAsyncMemoryLlmEnrichment } from '@/application/memory/schedule-async-memory-llm-enrichment'
import {
  RECALL_FALLBACK_SCAN_LIMIT,
  RECALL_SCAN_LIMIT
} from '@/application/recall/backends/recall-scan-limit'
import {
  createBookmarkMemoryItem,
  createTextExcerptMemoryItem
} from '@/core/memory/create-memory-item'
import { parseRecallClue } from '@/core/recall/parse-recall-clue'
import { keywordIndexRepository } from '@/infrastructure/indexeddb/keyword-index-repository'
import { memoryItemRepository } from '@/infrastructure/indexeddb/memory-item-repository'

describe('MemoryItemService captureTextExcerpt · enqueueExcerptMedia', () => {
  afterEach(() => {
    vi.clearAllMocks()
  })

  const excerptInput = {
    ownerId: 'o',
    sourceLocalProfileId: 'p',
    payload: {
      selectedText: 'plain text only excerpt body here',
      pageTitle: 'Manual page',
      sourceUrl: 'https://example.com/manual'
    },
    captureEntry: 'manual' as const
  }

  function stubCreateTextExcerptInvokingBuildMediaRefs() {
    vi.mocked(memoryItemRepository.createTextExcerpt).mockImplementation(async (input, options) => {
      const item = createTextExcerptMemoryItem({
        ownerId: 'o',
        sourceLocalProfileId: 'p',
        payload: input.payload,
        ...(input.clues ? { clues: input.clues } : {}),
        ...(input.captureEntry ? { captureEntry: input.captureEntry } : {})
      })
      let mediaRefCount = 0
      if (options?.buildMediaRefs) {
        const refs = await options.buildMediaRefs(item)
        mediaRefCount = refs.length
      }
      vi.mocked(memoryItemRepository.getById).mockResolvedValue(item)
      return { item, duplicate: false, mediaRefCount }
    })
  }

  it('手动无图摘录保存成功且 mediaRefCount 为零、不 kick 队列', async () => {
    stubCreateTextExcerptInvokingBuildMediaRefs()
    vi.mocked(buildExcerptMediaPendingRefs).mockResolvedValue([])
    const service = new MemoryItemService(memoryItemRepository)

    const result = await service.captureTextExcerpt(excerptInput, {
      enqueueExcerptMedia: true
    })

    expect(result.duplicate).toBe(false)
    expect(result.mediaRefCount).toBe(0)
    expect(result.item.type).toBe('text_excerpt')
    expect(buildExcerptMediaPendingRefs).toHaveBeenCalledOnce()
    expect(kickExcerptMediaQueue).not.toHaveBeenCalled()
    expect(scheduleAsyncMemoryLlmEnrichment).toHaveBeenCalledWith(result.item.id)
  })

  it('手动带图摘录保存成功、同事务 build refs 并 kick 队列', async () => {
    stubCreateTextExcerptInvokingBuildMediaRefs()
    vi.mocked(buildExcerptMediaPendingRefs).mockResolvedValue([
      { id: 'ref-1' } as never,
      { id: 'ref-2' } as never
    ])
    const service = new MemoryItemService(memoryItemRepository)

    const result = await service.captureTextExcerpt(
      {
        ...excerptInput,
        payload: {
          ...excerptInput.payload,
          selectedText: 'see ![a](https://cdn.example.com/a.png) image'
        }
      },
      { enqueueExcerptMedia: true }
    )

    expect(result.mediaRefCount).toBe(2)
    expect(clearExcerptMediaRepairInventoryCache).toHaveBeenCalledOnce()
    expect(kickExcerptMediaQueue).toHaveBeenCalledOnce()
    expect(memoryItemRepository.createTextExcerpt).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ buildMediaRefs: expect.any(Function) })
    )
  })

  it('重复摘录不重复 kick', async () => {
    const item = createTextExcerptMemoryItem({
      ownerId: 'o',
      sourceLocalProfileId: 'p',
      payload: excerptInput.payload
    })
    vi.mocked(memoryItemRepository.createTextExcerpt).mockResolvedValue({
      item,
      duplicate: true,
      mediaRefCount: 0
    })
    vi.mocked(memoryItemRepository.getById).mockResolvedValue(item)
    const service = new MemoryItemService(memoryItemRepository)

    const result = await service.captureTextExcerpt(excerptInput, {
      enqueueExcerptMedia: true
    })

    expect(result.duplicate).toBe(true)
    expect(kickExcerptMediaQueue).not.toHaveBeenCalled()
    // 无 titleSource=derived 的手动待生成 → 不补 enrichment
    expect(scheduleAsyncMemoryLlmEnrichment).not.toHaveBeenCalled()
    expect(scheduleAsyncMemoryEmbedding).not.toHaveBeenCalled()
  })

  it('duplicate 手动摘录标题待生成时入队 enrichment，不入队 embedding', async () => {
    const item = createTextExcerptMemoryItem({
      ownerId: 'o',
      sourceLocalProfileId: 'p',
      payload: {
        selectedText: 'Concrete body for pending title generation path',
        pageTitle: ''
      },
      clues: {
        title: 'Concrete body for pending title generation path',
        titleSource: 'derived'
      },
      captureEntry: 'manual'
    })
    vi.mocked(memoryItemRepository.createTextExcerpt).mockResolvedValue({
      item,
      duplicate: true,
      mediaRefCount: 0
    })
    vi.mocked(memoryItemRepository.getById).mockResolvedValue(item)
    const service = new MemoryItemService(memoryItemRepository)

    const result = await service.captureTextExcerpt(
      {
        payload: {
          selectedText: 'Concrete body for pending title generation path',
          pageTitle: ''
        },
        clues: {
          title: 'Concrete body for pending title generation path',
          titleSource: 'derived'
        },
        captureEntry: 'manual'
      },
      { enqueueExcerptMedia: true }
    )

    expect(result.duplicate).toBe(true)
    expect(scheduleAsyncMemoryLlmEnrichment).toHaveBeenCalledWith(item.id)
    expect(scheduleAsyncMemoryEmbedding).not.toHaveBeenCalled()
  })

  it('kick 同步抛错仍返回已保存条目', async () => {
    stubCreateTextExcerptInvokingBuildMediaRefs()
    vi.mocked(buildExcerptMediaPendingRefs).mockResolvedValue([{ id: 'ref-1' } as never])
    vi.mocked(kickExcerptMediaQueue).mockImplementation(() => {
      throw new Error('kick boom')
    })
    const service = new MemoryItemService(memoryItemRepository)

    await expect(
      service.captureTextExcerpt(
        {
          ...excerptInput,
          payload: {
            ...excerptInput.payload,
            selectedText: '![x](https://cdn.example.com/x.png)'
          }
        },
        { enqueueExcerptMedia: true }
      )
    ).resolves.toMatchObject({
      duplicate: false,
      mediaRefCount: 1
    })
    expect(kickExcerptMediaQueue).toHaveBeenCalledOnce()
  })
})

describe('MemoryItemService LLM enrichment 调度', () => {
  afterEach(() => {
    vi.clearAllMocks()
  })

  it('countActive 透传 countActiveByOwner', async () => {
    vi.mocked(memoryItemRepository.countActiveByOwner).mockResolvedValue(42)
    const service = new MemoryItemService(memoryItemRepository)
    await expect(service.countActive('text_excerpt')).resolves.toBe(42)
    expect(memoryItemRepository.countActiveByOwner).toHaveBeenCalledWith('text_excerpt')
  })

  it('listAllActive / hasAnyActive 透传 repository', async () => {
    vi.mocked(memoryItemRepository.listAllActiveByOwner).mockResolvedValue([])
    vi.mocked(memoryItemRepository.hasAnyActiveByOwner).mockResolvedValue(true)
    const service = new MemoryItemService(memoryItemRepository)
    await expect(service.listAllActive({ sort: 'newest' })).resolves.toEqual([])
    await expect(service.hasAnyActive()).resolves.toBe(true)
    expect(memoryItemRepository.listAllActiveByOwner).toHaveBeenCalledWith({ sort: 'newest' })
    expect(memoryItemRepository.hasAnyActiveByOwner).toHaveBeenCalledWith(undefined)
  })

  it('captureTextExcerpt 落库后调度异步 enrichment', async () => {
    const item = createBookmarkMemoryItem({
      ownerId: 'o',
      sourceLocalProfileId: 'p',
      payload: { title: 'excerpt-like', url: 'https://example.com/e' }
    })
    vi.mocked(memoryItemRepository.createTextExcerpt).mockResolvedValue({
      item: item as never,
      duplicate: false,
      mediaRefCount: 0
    })
    // 落库后会 getById 再读投影；须与 create 返回同 id（避免前序用例残留 mock）
    vi.mocked(memoryItemRepository.getById).mockResolvedValue(item as never)
    const service = new MemoryItemService(memoryItemRepository)
    await service.captureTextExcerpt({
      ownerId: 'o',
      sourceLocalProfileId: 'p',
      payload: {
        selectedText: 'hello world text',
        sourceUrl: 'https://example.com/e'
      }
    } as never)

    expect(scheduleAsyncMemoryLlmEnrichment).toHaveBeenCalledWith(item.id)
  })

  it('upsertBookmarkFromChrome 不调度 AI（与 bulk 一致，防万级书签刷配额）', async () => {
    const created = createBookmarkMemoryItem({
      ownerId: 'o',
      sourceLocalProfileId: 'p',
      payload: {
        title: 'A long enough new bookmark title',
        url: 'https://example.com/n',
        chromeBookmarkId: 'cb-1'
      }
    })
    vi.mocked(memoryItemRepository.upsertBookmarkFromChrome).mockResolvedValue({
      item: created,
      wrote: true,
      createdNew: false
    })

    const service = new MemoryItemService(memoryItemRepository)
    await service.upsertBookmarkFromChrome({
      payload: {
        title: 'A long enough new bookmark title',
        url: 'https://example.com/n',
        chromeBookmarkId: 'cb-1'
      }
    })
    expect(scheduleAsyncMemoryLlmEnrichment).not.toHaveBeenCalled()
    expect(scheduleAsyncMemoryEmbedding).not.toHaveBeenCalled()
  })
})

describe('MemoryItemService listForKeywordRecall', () => {
  afterEach(() => {
    vi.clearAllMocks()
  })

  it('约束邻域线索跳过倒排，直接全表扫', async () => {
    const bookmark = createBookmarkMemoryItem({
      ownerId: 'o',
      sourceLocalProfileId: 'p',
      payload: { title: 'Interview on X', url: 'https://x.com/a' }
    })
    vi.mocked(memoryItemRepository.listByOwner).mockImplementation(async options => {
      if (options?.type === 'bookmark') return [bookmark]
      if (options?.type === 'text_excerpt') return []
      return [bookmark]
    })
    const service = new MemoryItemService(memoryItemRepository)

    for (const clue of ['just saved bookmark', 'just saved']) {
      vi.mocked(keywordIndexRepository.lookupCandidateIdsByTokens).mockClear()
      const parsed = parseRecallClue(clue)
      const result = await service.listForKeywordRecall({ rawClue: clue, parsed })
      expect(result.source).toBe('scan')
      expect(result.items).toEqual([bookmark])
      expect(keywordIndexRepository.lookupCandidateIdsByTokens).not.toHaveBeenCalled()
    }
  })

  it('倒排返回空 id 时降级全表扫，避免假 no_match', async () => {
    const bookmark = createBookmarkMemoryItem({
      ownerId: 'o',
      sourceLocalProfileId: 'p',
      payload: { title: 'The Million Pound Note', url: 'https://example.com/m' }
    })
    vi.mocked(keywordIndexRepository.lookupCandidateIdsByTokens).mockResolvedValue({
      ids: [],
      rebuilt: false
    })
    vi.mocked(memoryItemRepository.listByOwner).mockResolvedValue([bookmark])
    const service = new MemoryItemService(memoryItemRepository)
    const parsed = parseRecallClue('Million Pound Note')

    const result = await service.listForKeywordRecall({
      rawClue: 'Million Pound Note',
      parsed
    })

    expect(result.source).toBe('scan')
    expect(result.items).toEqual([bookmark])
    expect(memoryItemRepository.listByOwner).toHaveBeenCalled()
  })

  it('倒排 id 读回空列表时也降级全表扫', async () => {
    const bookmark = createBookmarkMemoryItem({
      ownerId: 'o',
      sourceLocalProfileId: 'p',
      payload: { title: 'Oppenheimer', url: 'https://example.com/o' }
    })
    vi.mocked(keywordIndexRepository.lookupCandidateIdsByTokens).mockResolvedValue({
      ids: ['11111111-1111-4111-8111-111111111117'],
      rebuilt: false
    })
    vi.mocked(memoryItemRepository.getManyByIds).mockResolvedValue([])
    vi.mocked(memoryItemRepository.listByOwner).mockResolvedValue([bookmark])
    const service = new MemoryItemService(memoryItemRepository)
    const parsed = parseRecallClue('Oppenheimer')

    const result = await service.listForKeywordRecall({
      rawClue: 'Oppenheimer',
      parsed
    })

    expect(result.source).toBe('scan')
    expect(result.items).toEqual([bookmark])
  })

  it('Batch 3B：content posting 非空才扩 objectType；全空不因类型词锁倒排', async () => {
    const contentHit = createBookmarkMemoryItem({
      ownerId: 'o',
      sourceLocalProfileId: 'p',
      payload: {
        title: 'Cooking tips',
        url: 'https://example.com/cooking',
        domain: 'example.com'
      }
    })
    const typeBridge = createBookmarkMemoryItem({
      ownerId: 'o',
      sourceLocalProfileId: 'p',
      payload: {
        title: 'Weekly digest',
        url: 'https://video.example/watch/abc',
        domain: 'video.example'
      },
      // 废 host→类型表后须显式类型证据，否则 typeHardGate 空集误降级 scan
      clues: { tags: ['video'] }
    })
    const service = new MemoryItemService(memoryItemRepository)

    // content 命中 → 第二次只查增量类型词面 token（不重复 content）
    vi.mocked(keywordIndexRepository.lookupCandidateIdsByTokens)
      .mockResolvedValueOnce({ ids: [contentHit.id], rebuilt: false })
      .mockResolvedValueOnce({ ids: [typeBridge.id], rebuilt: false })
    vi.mocked(memoryItemRepository.getManyByIds).mockResolvedValue([contentHit, typeBridge])
    vi.mocked(memoryItemRepository.listByOwner).mockResolvedValue([])
    const withContent = parseRecallClue('the video about cooking tips')
    expect(withContent.objectTypes).toEqual(['video'])
    const expanded = await service.listForKeywordRecall({
      rawClue: 'the video about cooking tips',
      parsed: withContent
    })
    expect(keywordIndexRepository.lookupCandidateIdsByTokens).toHaveBeenCalledTimes(2)
    expect(expanded.source).toBe('inverted')
    expect(expanded.items.map(item => item.id)).toEqual(
      expect.arrayContaining([contentHit.id, typeBridge.id])
    )

    // content posting 全空 → 只查一次，不锁类型倒排，降级 scan
    vi.mocked(keywordIndexRepository.lookupCandidateIdsByTokens).mockReset()
    vi.mocked(keywordIndexRepository.lookupCandidateIdsByTokens).mockResolvedValue({
      ids: [],
      rebuilt: false
    })
    vi.mocked(memoryItemRepository.listByOwner).mockResolvedValue([typeBridge])
    const contentEmpty = parseRecallClue('the video about unicornzzzz')
    expect(contentEmpty.objectTypes).toEqual(['video'])
    const scanned = await service.listForKeywordRecall({
      rawClue: 'the video about unicornzzzz',
      parsed: contentEmpty
    })
    expect(keywordIndexRepository.lookupCandidateIdsByTokens).toHaveBeenCalledTimes(1)
    expect(scanned.source).toBe('scan')
    expect(scanned.items).toEqual([typeBridge])
  })

  it('倒排候选并入摘录，避免 posting 漏摘录导致假 no_match', async () => {
    const bookmark = createBookmarkMemoryItem({
      ownerId: 'o',
      sourceLocalProfileId: 'p',
      payload: { title: 'Unrelated bookmark', url: 'https://example.com/u' }
    })
    const excerpt = createTextExcerptMemoryItem({
      ownerId: 'o',
      sourceLocalProfileId: 'p',
      payload: {
        selectedText:
          'The Million Pound Note (1954) is a classic Gregory Peck comedy about a man handed a banknote he cannot spend.',
        sourceUrl: 'https://en.wikipedia.org/wiki/The_Million_Pound_Note',
        pageTitle: 'The Million Pound Note - Wikipedia'
      }
    })
    vi.mocked(keywordIndexRepository.lookupCandidateIdsByTokens).mockResolvedValue({
      ids: [bookmark.id],
      rebuilt: false
    })
    vi.mocked(memoryItemRepository.getManyByIds).mockResolvedValue([bookmark])
    vi.mocked(memoryItemRepository.listByOwner).mockImplementation(async options => {
      if (options?.type === 'text_excerpt') {
        return [excerpt]
      }
      if (options?.type === 'bookmark') {
        return [bookmark]
      }
      return []
    })
    const service = new MemoryItemService(memoryItemRepository)
    const parsed = parseRecallClue('Gregory Peck million pound note 1954')

    const result = await service.listForKeywordRecall({
      rawClue: 'Gregory Peck million pound note 1954',
      parsed
    })

    expect(result.source).toBe('inverted')
    // 倒排基项在前，再补摘录（AG-OPT-03：不再摘录前置）
    expect(result.items.map(item => item.id)).toEqual([bookmark.id, excerpt.id])
  })

  it('短词 js：倒排查 js posting（形态缩写已在建索引写入）', async () => {
    const jsCookie = createBookmarkMemoryItem({
      ownerId: 'o',
      sourceLocalProfileId: 'p',
      payload: { title: 'js-cookie - npm', url: 'https://www.npmjs.com/package/js-cookie' }
    })
    const javascriptTutorial = createBookmarkMemoryItem({
      ownerId: 'o',
      sourceLocalProfileId: 'p',
      payload: {
        title: '现代 JavaScript 教程',
        url: 'https://zh.javascript.info/'
      }
    })
    const mdn = createBookmarkMemoryItem({
      ownerId: 'o',
      sourceLocalProfileId: 'p',
      payload: {
        title: 'JavaScript | MDN',
        url: 'https://developer.mozilla.org/en-US/docs/Web/JavaScript'
      }
    })
    // 索引重建后 posting「js」含字面 js-cookie + 形态缩写自 JavaScript 标题的条目
    vi.mocked(keywordIndexRepository.lookupCandidateIdsByTokens).mockResolvedValue({
      ids: [jsCookie.id, javascriptTutorial.id, mdn.id],
      rebuilt: false
    })
    vi.mocked(memoryItemRepository.getManyByIds).mockResolvedValue([
      jsCookie,
      javascriptTutorial,
      mdn
    ])
    vi.mocked(memoryItemRepository.listByOwner).mockImplementation(async options => {
      if (options?.type === 'text_excerpt') {
        return []
      }
      return []
    })
    const service = new MemoryItemService(memoryItemRepository)
    const parsed = parseRecallClue('js')

    const result = await service.listForKeywordRecall({ rawClue: 'js', parsed })

    expect(result.source).toBe('inverted')
    expect(keywordIndexRepository.lookupCandidateIdsByTokens).toHaveBeenCalledWith(
      expect.arrayContaining(['js'])
    )
    const ids = result.items.map(item => item.id)
    expect(ids).toEqual(expect.arrayContaining([jsCookie.id, javascriptTutorial.id, mdn.id]))
  })

  it('短词 css：走倒排（形态缩写入索引后不再盲扫）', async () => {
    const cssBookmark = createBookmarkMemoryItem({
      ownerId: 'o',
      sourceLocalProfileId: 'p',
      payload: {
        title: 'CSS: Cascading Style Sheets | MDN',
        url: 'https://developer.mozilla.org/en-US/docs/Web/CSS'
      }
    })
    vi.mocked(keywordIndexRepository.lookupCandidateIdsByTokens).mockResolvedValue({
      ids: [cssBookmark.id],
      rebuilt: false
    })
    vi.mocked(memoryItemRepository.getManyByIds).mockResolvedValue([cssBookmark])
    vi.mocked(memoryItemRepository.listByOwner).mockImplementation(async options => {
      if (options?.type === 'text_excerpt') {
        return []
      }
      return []
    })
    const service = new MemoryItemService(memoryItemRepository)

    const result = await service.listForKeywordRecall({
      rawClue: 'css',
      parsed: parseRecallClue('css')
    })
    expect(result.source).toBe('inverted')
    expect(keywordIndexRepository.lookupCandidateIdsByTokens).toHaveBeenCalledWith(
      expect.arrayContaining(['css'])
    )
  })

  it('长词 javascript：仍可走倒排预过滤', async () => {
    const javascriptTutorial = createBookmarkMemoryItem({
      ownerId: 'o',
      sourceLocalProfileId: 'p',
      payload: {
        title: '现代 JavaScript 教程',
        url: 'https://zh.javascript.info/'
      }
    })
    vi.mocked(keywordIndexRepository.lookupCandidateIdsByTokens).mockResolvedValue({
      ids: [javascriptTutorial.id],
      rebuilt: false
    })
    vi.mocked(memoryItemRepository.getManyByIds).mockResolvedValue([javascriptTutorial])
    vi.mocked(memoryItemRepository.listByOwner).mockImplementation(async options => {
      if (options?.type === 'text_excerpt') {
        return []
      }
      return []
    })
    const service = new MemoryItemService(memoryItemRepository)
    const result = await service.listForKeywordRecall({
      rawClue: 'javascript',
      parsed: parseRecallClue('javascript')
    })

    expect(result.source).toBe('inverted')
    expect(keywordIndexRepository.lookupCandidateIdsByTokens).toHaveBeenCalled()
    expect(result.items.map(item => item.id)).toEqual([javascriptTutorial.id])
  })

  it('倒排有 id 但关键词探针无命中时降级全表扫', async () => {
    const wrongBookmark = createBookmarkMemoryItem({
      ownerId: 'o',
      sourceLocalProfileId: 'p',
      payload: { title: 'NotebookLM', url: 'https://notebooklm.google.com' }
    })
    const excerpt = createTextExcerptMemoryItem({
      ownerId: 'o',
      sourceLocalProfileId: 'p',
      payload: {
        selectedText:
          'The Million Pound Note (1954) is a classic Gregory Peck comedy about a man handed a banknote he cannot spend.',
        sourceUrl: 'https://en.wikipedia.org/wiki/The_Million_Pound_Note',
        pageTitle: 'The Million Pound Note - Wikipedia'
      }
    })
    vi.mocked(keywordIndexRepository.lookupCandidateIdsByTokens).mockResolvedValue({
      ids: [wrongBookmark.id],
      rebuilt: false
    })
    vi.mocked(memoryItemRepository.getManyByIds).mockResolvedValue([wrongBookmark])
    vi.mocked(memoryItemRepository.listByOwner).mockImplementation(async options => {
      // 对称补扫不灌入目标摘录 → keywordProbe 失败 → 降级全表扫（I2 护栏）
      if (options?.type === 'text_excerpt') {
        return []
      }
      if (options?.type === 'bookmark') {
        return [wrongBookmark]
      }
      return [excerpt, wrongBookmark]
    })
    const service = new MemoryItemService(memoryItemRepository)
    const parsed = parseRecallClue('Gregory Peck million pound note 1954')

    const result = await service.listForKeywordRecall({
      rawClue: 'Gregory Peck million pound note 1954',
      parsed
    })

    expect(result.source).toBe('scan')
    // fallback listByOwner 顺序保留；本例 mock 无额外摘录可补
    expect(result.items.map(item => item.id)).toEqual([excerpt.id, wrongBookmark.id])
  })

  it('全表扫直接含摘录（不再二次 list 摘录）', async () => {
    const bookmarks = Array.from({ length: 3 }, (_, index) =>
      createBookmarkMemoryItem({
        ownerId: 'o',
        sourceLocalProfileId: 'p',
        payload: { title: `Bookmark ${index}`, url: `https://example.com/b${index}` }
      })
    )
    const excerpt = createTextExcerptMemoryItem({
      ownerId: 'o',
      sourceLocalProfileId: 'p',
      payload: {
        selectedText:
          'The Million Pound Note (1954) is a classic Gregory Peck comedy about a man handed a banknote he cannot spend.',
        sourceUrl: 'https://en.wikipedia.org/wiki/The_Million_Pound_Note',
        pageTitle: 'The Million Pound Note - Wikipedia'
      }
    })
    vi.mocked(keywordIndexRepository.lookupCandidateIdsByTokens).mockResolvedValue({
      ids: [],
      rebuilt: false
    })
    // 全表扫 listByOwner（无 type）须一次返回书签+摘录
    vi.mocked(memoryItemRepository.listByOwner).mockResolvedValue([...bookmarks, excerpt])
    const service = new MemoryItemService(memoryItemRepository)
    const parsed = parseRecallClue('Gregory Peck million pound note 1954')

    const result = await service.listForKeywordRecall({
      rawClue: 'Gregory Peck million pound note 1954',
      parsed
    })

    expect(result.source).toBe('scan')
    expect(result.items.map(item => item.id)).toContain(excerpt.id)
    expect(result.items.map(item => item.id)).toEqual([
      bookmarks[0]?.id,
      bookmarks[1]?.id,
      bookmarks[2]?.id,
      excerpt.id
    ])
    expect(memoryItemRepository.listByOwner).not.toHaveBeenCalledWith(
      expect.objectContaining({ type: 'text_excerpt' })
    )
  })

  /**
   * 阶段六 D：cold memory 修复。
   * 倒排无命中 + 全表 fallback → 即使库内 30K 条，老条目仍能进入候选。
   *
   * 阶段一实验一曾确认 RECALL_SCAN_LIMIT = 20000 会让 rank 20001+ 不可见；
   * 现在 RECALL_FALLBACK_SCAN_LIMIT = 100000。
   */
  it('倒排 fallback：库内 30K 时仍能召回老条目（cold memory 修复）', async () => {
    const oldBookmark = createBookmarkMemoryItem({
      ownerId: 'o',
      sourceLocalProfileId: 'p',
      payload: {
        title: 'Gregory Peck Million Pound Note 1954',
        url: 'https://en.wikipedia.org/wiki/The_Million_Pound_Note'
      }
    })

    // 模拟库内 30K 条；老条目在 updatedAt DESC 排序的末尾
    const bigVault = Array.from({ length: 30000 }, (_, i) => ({
      ...createBookmarkMemoryItem({
        ownerId: 'o',
        sourceLocalProfileId: 'p',
        payload: { title: `Filler ${i}`, url: `https://example.com/${i}` }
      }),
      id: `filler-${i}`
    }))
    // 把老条目放在排序末尾（updatedAt 最早）
    bigVault.push(oldBookmark)

    vi.mocked(keywordIndexRepository.lookupCandidateIdsByTokens).mockResolvedValue({
      ids: [],
      rebuilt: false
    })
    vi.mocked(memoryItemRepository.listByOwner).mockImplementation(async options => {
      if (options?.type === 'text_excerpt') {
        return []
      }
      return bigVault
    })
    const service = new MemoryItemService(memoryItemRepository)
    const parsed = parseRecallClue('Gregory Peck million pound')

    const result = await service.listForKeywordRecall({ rawClue: '', parsed })

    expect(result.source).toBe('scan')
    // 关键断言：老条目（updatedAt 排序末尾）必须出现在候选中
    expect(result.items.map(item => item.id)).toContain(oldBookmark.id)
  })

  /**
   * 阶段六 D：fallback 上限是 OOM 安全阀，不是产品承诺。
   * 若真实库 > 100K → 超出部分截断（与之前 RECALL_SCAN_LIMIT 同样的语义但更宽松）。
   */
  it('fallback：库内 > 100K 时按 RECALL_FALLBACK_SCAN_LIMIT 截断', async () => {
    const bigVault = Array.from({ length: 100500 }, (_, i) => ({
      ...createBookmarkMemoryItem({
        ownerId: 'o',
        sourceLocalProfileId: 'p',
        payload: { title: `Filler ${i}`, url: `https://example.com/${i}` }
      }),
      id: `filler-${i}`
    }))

    vi.mocked(keywordIndexRepository.lookupCandidateIdsByTokens).mockResolvedValue({
      ids: [],
      rebuilt: false
    })
    vi.mocked(memoryItemRepository.listByOwner).mockImplementation(async options => {
      if (options?.type === 'text_excerpt') {
        return []
      }
      // 模拟 repository 按 limit 截断
      const limit = options?.limit ?? 100
      return bigVault.slice(0, limit)
    })
    const service = new MemoryItemService(memoryItemRepository)
    const parsed = parseRecallClue('foo')

    const result = await service.listForKeywordRecall({ rawClue: '', parsed })

    // 截断到 100K（OOM 安全阀）
    expect(result.items.length).toBeLessThanOrEqual(100000)
  })

  /**
   * 摘录覆盖回归：对称补扫 text_excerpt 须以 RECALL_FALLBACK_SCAN_LIMIT 为上限，
   * 不得按新近顺序截到 500；倒排无关命中时旧摘录仍须进入候选。
   */
  it('摘录超过 500 条时，旧摘录仍可被召回', async () => {
    const oldExcerpt = createTextExcerptMemoryItem({
      ownerId: 'o',
      sourceLocalProfileId: 'p',
      payload: {
        selectedText:
          'Ancient orchid spore print colors under humid greenhouse lamps — unique marker phrase.',
        sourceUrl: 'https://example.com/ancient-orchid-spore',
        pageTitle: 'Orchid spore notes'
      }
    })
    const newerExcerpts = Array.from({ length: 500 }, (_, index) =>
      createTextExcerptMemoryItem({
        ownerId: 'o',
        sourceLocalProfileId: 'p',
        payload: {
          selectedText: `Newer filler excerpt body number ${index} about gardening tips.`,
          sourceUrl: `https://example.com/filler-excerpt-${index}`,
          pageTitle: `Filler ${index}`
        }
      })
    )
    // 倒排返回无关书签，且书签正文能过关键词探针 → 锁死 inverted 路径（不降级全表扫）
    const unrelatedBookmark = createBookmarkMemoryItem({
      ownerId: 'o',
      sourceLocalProfileId: 'p',
      payload: {
        title: 'orchid greenhouse humid lamps',
        url: 'https://example.com/unrelated-bookmark'
      }
    })

    vi.mocked(keywordIndexRepository.lookupCandidateIdsByTokens).mockResolvedValue({
      ids: [unrelatedBookmark.id],
      rebuilt: false
    })
    vi.mocked(memoryItemRepository.getManyByIds).mockResolvedValue([unrelatedBookmark])
    vi.mocked(memoryItemRepository.listByOwner).mockImplementation(async options => {
      if (options?.type === 'text_excerpt') {
        const limit = options.limit ?? 100
        // 模拟仓库 newest-first + limit：旧摘录在第 501 位；limit≥501 时纳入
        return [...newerExcerpts, oldExcerpt].slice(0, limit)
      }
      if (options?.type === 'bookmark') {
        return [unrelatedBookmark]
      }
      return [oldExcerpt, ...newerExcerpts, unrelatedBookmark]
    })

    const service = new MemoryItemService(memoryItemRepository)
    const clue = 'ancient orchid spore print colors'
    const result = await service.listForKeywordRecall({
      rawClue: clue,
      parsed: parseRecallClue(clue)
    })

    expect(result.source).toBe('inverted')
    expect(result.items.map(item => item.id)).toContain(oldExcerpt.id)
    expect(memoryItemRepository.listByOwner).toHaveBeenCalledWith({
      type: 'text_excerpt',
      limit: RECALL_FALLBACK_SCAN_LIMIT
    })
  })

  /**
   * 倒排存在无关命中时，目标摘录仍须进入候选（对称补扫护栏；书签→摘录方向）。
   */
  it('倒排索引存在无关命中时，目标摘录仍可召回', async () => {
    const targetExcerpt = createTextExcerptMemoryItem({
      ownerId: 'o',
      sourceLocalProfileId: 'p',
      payload: {
        selectedText:
          'Dart frog bioactive vivarium substrate recipe with leaf litter and springtails.',
        sourceUrl: 'https://example.com/dart-frog-vivarium',
        pageTitle: 'Vivarium notes'
      }
    })
    const noiseBookmark = createBookmarkMemoryItem({
      ownerId: 'o',
      sourceLocalProfileId: 'p',
      payload: {
        title: 'Unrelated news about city traffic',
        url: 'https://example.com/traffic-noise'
      }
    })

    vi.mocked(keywordIndexRepository.lookupCandidateIdsByTokens).mockResolvedValue({
      ids: [noiseBookmark.id],
      rebuilt: false
    })
    vi.mocked(memoryItemRepository.getManyByIds).mockResolvedValue([noiseBookmark])
    vi.mocked(memoryItemRepository.listByOwner).mockImplementation(async options => {
      if (options?.type === 'text_excerpt') {
        return [targetExcerpt]
      }
      if (options?.type === 'bookmark') {
        return [noiseBookmark]
      }
      return [noiseBookmark, targetExcerpt]
    })

    const service = new MemoryItemService(memoryItemRepository)
    const clue = 'dart frog bioactive vivarium springtails'
    const result = await service.listForKeywordRecall({
      rawClue: clue,
      parsed: parseRecallClue(clue)
    })

    // 期望仍走 inverted（merge 后探针命中摘录），且目标在候选内
    expect(result.source).toBe('inverted')
    expect(result.items.map(item => item.id)).toContain(targetExcerpt.id)
  })

  /**
   * AG-OPT-03：海量摘录不得挤掉倒排命中的书签。
   * 20000 摘录 + 1 倒排书签 → 书签须存活于最终候选。
   */
  it('倒排路径：20000 摘录不得挤掉倒排命中书签', async () => {
    const bookmark = createBookmarkMemoryItem({
      ownerId: 'o',
      sourceLocalProfileId: 'p',
      payload: {
        title: 'Today saved unique bookmark phrase xylophone',
        url: 'https://example.com/today-bookmark'
      }
    })
    const excerpts = Array.from({ length: RECALL_SCAN_LIMIT }, (_, index) =>
      createTextExcerptMemoryItem({
        ownerId: 'o',
        sourceLocalProfileId: 'p',
        payload: {
          selectedText: `Filler excerpt body ${index} about unrelated gardening.`,
          sourceUrl: `https://example.com/ex-${index}`,
          pageTitle: `Filler ${index}`
        }
      })
    )
    vi.mocked(keywordIndexRepository.lookupCandidateIdsByTokens).mockResolvedValue({
      ids: [bookmark.id],
      rebuilt: false
    })
    vi.mocked(memoryItemRepository.getManyByIds).mockResolvedValue([bookmark])
    vi.mocked(memoryItemRepository.listByOwner).mockImplementation(async options => {
      if (options?.type === 'text_excerpt') {
        const limit = options.limit ?? excerpts.length
        return excerpts.slice(0, limit)
      }
      if (options?.type === 'bookmark') {
        return [bookmark]
      }
      return [bookmark, ...excerpts]
    })
    const service = new MemoryItemService(memoryItemRepository)
    const clue = 'xylophone bookmark phrase'
    const result = await service.listForKeywordRecall({
      rawClue: clue,
      parsed: parseRecallClue(clue)
    })

    expect(result.source).toBe('inverted')
    expect(result.items.map(item => item.id)).toContain(bookmark.id)
    expect(result.items.length).toBeLessThanOrEqual(RECALL_SCAN_LIMIT)
  })

  /**
   * I1 / X-04：倒排仅命中摘录且过 keywordProbe 时，须对称补入无词面重合的书签，且 source 仍为 inverted。
   * 既有护栏「倒排仅命中书签 → 补摘录」见上「摘录超过 500…」「倒排索引存在无关命中…」。
   */
  it('倒排仅命中摘录时仍补入无词面重合书签且保持 inverted', async () => {
    const hitExcerpt = createTextExcerptMemoryItem({
      ownerId: 'o',
      sourceLocalProfileId: 'p',
      payload: {
        selectedText: 'Unique marker phrase about alpine lichen pigments under ultraviolet lamps.',
        sourceUrl: 'https://example.com/lichen-pigments',
        pageTitle: 'Lichen notes'
      }
    })
    // 书签标题/URL 与线索无词面重合 → 倒排不会命中；对称补扫须仍纳入候选
    const silentBookmark = createBookmarkMemoryItem({
      ownerId: 'o',
      sourceLocalProfileId: 'p',
      payload: {
        title: 'City transit timetable archive',
        url: 'https://example.com/transit-timetable'
      }
    })

    vi.mocked(keywordIndexRepository.lookupCandidateIdsByTokens).mockResolvedValue({
      ids: [hitExcerpt.id],
      rebuilt: false
    })
    vi.mocked(memoryItemRepository.getManyByIds).mockResolvedValue([hitExcerpt])
    vi.mocked(memoryItemRepository.listByOwner).mockImplementation(async options => {
      if (options?.type === 'text_excerpt') {
        return [hitExcerpt]
      }
      if (options?.type === 'bookmark') {
        return [silentBookmark]
      }
      return [hitExcerpt, silentBookmark]
    })

    const service = new MemoryItemService(memoryItemRepository)
    const clue = 'alpine lichen pigments ultraviolet'
    const result = await service.listForKeywordRecall({
      rawClue: clue,
      parsed: parseRecallClue(clue)
    })

    expect(result.source).toBe('inverted')
    const ids = result.items.map(item => item.id)
    expect(ids).toContain(hitExcerpt.id)
    expect(ids).toContain(silentBookmark.id)
  })

  /**
   * I4：书签超 500 且倒排仅命中摘录时，老书签不得被新近小窗口挤出；拉取 limit 须为 FALLBACK 量级。
   */
  it('书签超过 500 条且倒排仅命中摘录时，旧书签仍入候选', async () => {
    const hitExcerpt = createTextExcerptMemoryItem({
      ownerId: 'o',
      sourceLocalProfileId: 'p',
      payload: {
        selectedText:
          'Rare cedar resin distillation notes from highland kilns — unique marker phrase.',
        sourceUrl: 'https://example.com/cedar-resin',
        pageTitle: 'Cedar resin'
      }
    })
    const oldBookmark = createBookmarkMemoryItem({
      ownerId: 'o',
      sourceLocalProfileId: 'p',
      payload: {
        title: 'Ancient cedar kiln logbook',
        url: 'https://example.com/ancient-cedar-kiln'
      }
    })
    const newerBookmarks = Array.from({ length: 500 }, (_, index) =>
      createBookmarkMemoryItem({
        ownerId: 'o',
        sourceLocalProfileId: 'p',
        payload: {
          title: `Newer filler bookmark ${index}`,
          url: `https://example.com/filler-bookmark-${index}`
        }
      })
    )

    vi.mocked(keywordIndexRepository.lookupCandidateIdsByTokens).mockResolvedValue({
      ids: [hitExcerpt.id],
      rebuilt: false
    })
    vi.mocked(memoryItemRepository.getManyByIds).mockResolvedValue([hitExcerpt])
    vi.mocked(memoryItemRepository.listByOwner).mockImplementation(async options => {
      if (options?.type === 'text_excerpt') {
        return [hitExcerpt]
      }
      if (options?.type === 'bookmark') {
        const limit = options.limit ?? 100
        // newest-first：旧书签在第 501 位；limit≥501 时纳入
        return [...newerBookmarks, oldBookmark].slice(0, limit)
      }
      return [hitExcerpt, ...newerBookmarks, oldBookmark]
    })

    const service = new MemoryItemService(memoryItemRepository)
    const clue = 'cedar resin distillation highland kilns'
    const result = await service.listForKeywordRecall({
      rawClue: clue,
      parsed: parseRecallClue(clue)
    })

    expect(result.source).toBe('inverted')
    expect(result.items.map(item => item.id)).toContain(oldBookmark.id)
    expect(memoryItemRepository.listByOwner).toHaveBeenCalledWith({
      type: 'bookmark',
      limit: RECALL_FALLBACK_SCAN_LIMIT
    })
  })

  /**
   * AG-OPT-03 / I1：对称补扫后倒排基项须在 items 前部；limit 截断时基项保留。
   */
  it('对称补扫：倒排基项优先且 limit 截断时基项保留', async () => {
    const baseExcerpt = createTextExcerptMemoryItem({
      ownerId: 'o',
      sourceLocalProfileId: 'p',
      payload: {
        selectedText: 'Base inverted hit about quartz resonance chambers unique phrase.',
        sourceUrl: 'https://example.com/quartz-resonance',
        pageTitle: 'Quartz notes'
      }
    })
    const fillerBookmarks = Array.from({ length: 30 }, (_, index) =>
      createBookmarkMemoryItem({
        ownerId: 'o',
        sourceLocalProfileId: 'p',
        payload: {
          title: `Filler bookmark body ${index}`,
          url: `https://example.com/filler-bm-${index}`
        }
      })
    )

    vi.mocked(keywordIndexRepository.lookupCandidateIdsByTokens).mockResolvedValue({
      ids: [baseExcerpt.id],
      rebuilt: false
    })
    vi.mocked(memoryItemRepository.getManyByIds).mockResolvedValue([baseExcerpt])
    vi.mocked(memoryItemRepository.listByOwner).mockImplementation(async options => {
      if (options?.type === 'text_excerpt') {
        return [baseExcerpt]
      }
      if (options?.type === 'bookmark') {
        return fillerBookmarks
      }
      return [baseExcerpt, ...fillerBookmarks]
    })

    const service = new MemoryItemService(memoryItemRepository)
    const clue = 'quartz resonance chambers'
    const result = await service.listForKeywordRecall({
      rawClue: clue,
      parsed: parseRecallClue(clue),
      limit: 10
    })

    expect(result.source).toBe('inverted')
    expect(result.items[0]?.id).toBe(baseExcerpt.id)
    expect(result.items.some(item => item.type === 'bookmark')).toBe(true)
    expect(result.items.length).toBe(10)
  })

  it('token 扩池合并后 id 上限不超过 KEYWORD_INDEX_CANDIDATE_ID_CAP（content 优先）', async () => {
    const { KEYWORD_INDEX_CANDIDATE_ID_CAP } = await import('@/infrastructure/indexeddb/constants')
    const contentIds = Array.from(
      { length: KEYWORD_INDEX_CANDIDATE_ID_CAP },
      (_, i) => `11111111-1111-4111-8111-${String(i).padStart(12, '0')}`
    )
    const typeOnlyId = '22222222-2222-4222-8222-222222222222'
    vi.mocked(keywordIndexRepository.lookupCandidateIdsByTokens)
      .mockResolvedValueOnce({ ids: contentIds, rebuilt: false })
      .mockResolvedValueOnce({ ids: [typeOnlyId], rebuilt: false })
    vi.mocked(memoryItemRepository.getManyByIds).mockResolvedValue([])
    vi.mocked(memoryItemRepository.listByOwner).mockResolvedValue([])
    const service = new MemoryItemService(memoryItemRepository)
    const withContent = parseRecallClue('the video about cooking tips')
    await service.listForKeywordRecall({
      rawClue: 'the video about cooking tips',
      parsed: withContent
    })
    expect(memoryItemRepository.getManyByIds).toHaveBeenCalled()
    const passedIds = vi.mocked(memoryItemRepository.getManyByIds).mock.calls[0]?.[0] ?? []
    expect(passedIds.length).toBe(KEYWORD_INDEX_CANDIDATE_ID_CAP)
    expect(passedIds).not.toContain(typeOnlyId)
  })

  it('token lookup：类型扩池只查增量 token，不重复查 content token', async () => {
    const contentHit = createBookmarkMemoryItem({
      ownerId: 'o',
      sourceLocalProfileId: 'p',
      payload: {
        title: 'cooking tips for weeknight pasta',
        url: 'https://example.com/cooking'
      }
    })
    const typeBridge = createBookmarkMemoryItem({
      ownerId: 'o',
      sourceLocalProfileId: 'p',
      payload: {
        title: 'Weekly digest',
        url: 'https://video.example/watch/abc',
        domain: 'video.example'
      }
    })
    const lookedUpTokens: string[][] = []
    vi.mocked(keywordIndexRepository.lookupCandidateIdsByTokens).mockImplementation(
      async tokens => {
        lookedUpTokens.push([...tokens])
        if (lookedUpTokens.length === 1) {
          return { ids: [contentHit.id], rebuilt: false }
        }
        return { ids: [typeBridge.id], rebuilt: false }
      }
    )
    vi.mocked(memoryItemRepository.getManyByIds).mockResolvedValue([contentHit, typeBridge])
    vi.mocked(memoryItemRepository.listByOwner).mockResolvedValue([])
    const service = new MemoryItemService(memoryItemRepository)
    const withContent = parseRecallClue('the video about cooking tips')
    expect(withContent.objectTypes).toEqual(['video'])

    await service.listForKeywordRecall({
      rawClue: 'the video about cooking tips',
      parsed: withContent
    })

    expect(lookedUpTokens.length).toBe(2)
    const contentSet = new Set(lookedUpTokens[0])
    for (const token of lookedUpTokens[1] ?? []) {
      expect(contentSet.has(token)).toBe(false)
    }
  })

  it('倒排不锁死：主题词命中非视频时对称补扫纳入无主题视频书签且保持 inverted', async () => {
    const themeArticle = createBookmarkMemoryItem({
      ownerId: 'o',
      sourceLocalProfileId: 'p',
      payload: {
        title: '漫威宇宙设定资料',
        url: 'https://wiki.example.com/mcu-lore',
        domain: 'wiki.example.com'
      }
    })
    const videoNoTheme = createBookmarkMemoryItem({
      ownerId: 'o',
      sourceLocalProfileId: 'p',
      payload: {
        title: '复仇者联盟4',
        url: 'https://www.iqiyi.com/v_avengers4_lock.html',
        domain: 'www.iqiyi.com'
      },
      // 废 host→类型表后对称补扫仍须类型证据，否则硬门空集降级 scan
      clues: { tags: ['video'] }
    })
    // 倒排只回非视频主题命中；视频标题无「漫威」故不在 posting——对称补扫须仍纳入
    vi.mocked(keywordIndexRepository.lookupCandidateIdsByTokens).mockResolvedValue({
      ids: [themeArticle.id],
      rebuilt: false
    })
    vi.mocked(memoryItemRepository.getManyByIds).mockResolvedValue([themeArticle])
    vi.mocked(memoryItemRepository.listByOwner).mockImplementation(async options => {
      if (options?.type === 'text_excerpt') {
        return []
      }
      if (options?.type === 'bookmark') {
        return [themeArticle, videoNoTheme]
      }
      return [themeArticle, videoNoTheme]
    })
    const service = new MemoryItemService(memoryItemRepository)
    const parsed = parseRecallClue('想看漫威的视频')
    expect(parsed.typeAnchor).toBe('video')

    const result = await service.listForKeywordRecall({
      rawClue: '想看漫威的视频',
      parsed
    })

    // 对称补扫后类型证据非空 → 不再降级 scan；视频书签已在 inverted 候选内
    expect(result.source).toBe('inverted')
    expect(result.items.map(item => item.id)).toContain(videoNoTheme.id)
  })

  /**
   * AG-OPT-03：约束邻域按 type 保底配额；老摘录不得清空当日新书签。
   */
  it('forces embedding recompute after updateNote, updateNoteEntry, and deleteNoteEntryForItem', async () => {
    const item = createTextExcerptMemoryItem({
      ownerId: 'o',
      sourceLocalProfileId: 'p',
      payload: {
        selectedText: 'Note force recompute body for embedding text',
        pageTitle: 'Note page'
      },
      clues: { note: 'old note' }
    })
    vi.mocked(memoryItemRepository.getById).mockResolvedValue(item)
    const service = new MemoryItemService(memoryItemRepository)

    await service.updateNote(item.id, 'appended note body for timeline')
    expect(scheduleAsyncMemoryEmbedding).toHaveBeenCalledWith(item.id, { force: true })

    vi.mocked(scheduleAsyncMemoryEmbedding).mockClear()
    await service.updateNoteEntry({
      memoryItemId: item.id,
      noteEntryId: 'ne-1',
      body: 'edited note entry body'
    })
    expect(scheduleAsyncMemoryEmbedding).toHaveBeenCalledWith(item.id, { force: true })

    vi.mocked(scheduleAsyncMemoryEmbedding).mockClear()
    await service.deleteNoteEntryForItem({
      memoryItemId: item.id,
      noteEntryId: 'ne-1'
    })
    expect(scheduleAsyncMemoryEmbedding).toHaveBeenCalledWith(item.id, { force: true })
  })

  it('约束邻域：20000 摘录不得清空当日新书签', async () => {
    const todayBookmark = createBookmarkMemoryItem({
      ownerId: 'o',
      sourceLocalProfileId: 'p',
      payload: {
        title: 'Just saved today bookmark',
        url: 'https://example.com/just-saved-today'
      }
    })
    const excerpts = Array.from({ length: RECALL_SCAN_LIMIT }, (_, index) =>
      createTextExcerptMemoryItem({
        ownerId: 'o',
        sourceLocalProfileId: 'p',
        payload: {
          selectedText: `Old excerpt ${index}`,
          sourceUrl: `https://example.com/old-ex-${index}`,
          pageTitle: `Old ${index}`
        }
      })
    )
    vi.mocked(memoryItemRepository.listByOwner).mockImplementation(async options => {
      if (options?.type === 'bookmark') {
        const limit = options.limit ?? 1
        return [todayBookmark].slice(0, limit)
      }
      if (options?.type === 'text_excerpt') {
        const limit = options.limit ?? excerpts.length
        return excerpts.slice(0, limit)
      }
      return [...excerpts, todayBookmark]
    })
    const service = new MemoryItemService(memoryItemRepository)
    const clue = 'just saved bookmark'
    const result = await service.listForKeywordRecall({
      rawClue: clue,
      parsed: parseRecallClue(clue)
    })

    expect(result.source).toBe('scan')
    expect(result.items.map(item => item.id)).toContain(todayBookmark.id)
    expect(result.items.length).toBeLessThanOrEqual(RECALL_SCAN_LIMIT)
  })
})
