import { describe, expect, it } from 'vitest'

import {
  RECALL_ORCHESTRATION_OBJECT_TYPE_BOOST,
  applyParsedClueScoreBoosts,
  buildFilterClueFromParsed,
  buildPostingLookupClueFromParsed,
  pickPostingLookupTokensFromParsed,
  injectTopic,
  memoryItemInTimeRange,
  memoryItemMatchesObjectType,
  recallByKeywordWithParsedClue
} from '@/core/recall/orchestrate-keyword-recall'
import {
  extractDocumentIndexTokens,
  pickPostingLookupTokens
} from '@/core/recall/extract-document-index-tokens'
import { parseRecallClue } from '@/core/recall/parse-recall-clue'
import type { ParsedRecallClue } from '@/core/recall/parse-recall-clue-types'
import { recallByKeyword } from '@/core/recall/build-recall-result'
import {
  createBookmarkMemoryItem,
  createTextExcerptMemoryItem
} from '@/core/memory/create-memory-item'

const OWNER = '11111111-1111-4111-8111-111111111111'
const PROFILE = '22222222-2222-4222-8222-222222222222'
const NOW_MS = Date.parse('2026-07-28T12:00:00.000Z')

describe('buildFilterClueFromParsed / buildPostingLookupClueFromParsed', () => {
  it('优先用 contentTerms（精排不含类型词面）', () => {
    const parsed = parseRecallClue('yesterday saved a poem about Li Bai', { nowMs: NOW_MS })
    expect(parsed.objectTypes).toEqual(expect.arrayContaining(['poem']))
    expect(buildFilterClueFromParsed(parsed)).toBe('li bai')
    expect(buildPostingLookupClueFromParsed(parsed)).toBe('li bai poem')
  })

  it('无 contentTerms 时回退到对象类型词面（canonical English）', () => {
    const parsed = parseRecallClue("the article I didn't finish reading a while ago", {
      nowMs: NOW_MS
    })
    expect(parsed.contentTerms).toEqual([])
    expect(buildFilterClueFromParsed(parsed)).toBe('article')
    expect(buildPostingLookupClueFromParsed(parsed)).toBe('article')
  })

  it('content terms pass through without topic alias expansion', () => {
    const parsed = parseRecallClue('wwii related video', { nowMs: NOW_MS })
    expect(parsed.objectTypes).toEqual(['video'])
    expect(buildFilterClueFromParsed(parsed)).toBe('wwii')
    expect(buildPostingLookupClueFromParsed(parsed)).toBe('wwii video')
  })

  /**
   * Batch 3B：类型词被 parse 占槽后，posting 查表仍须能命中书签 URL/title 同形词面。
   * 变体：video（domain/URL）/ page（title）— 同类机制，禁止单条特例。
   * 精排 filterClue 不含类型词，避免泛类型词抬分导致排序回退。
   */
  it('posting 查表含类型词面，可命中 URL/title 同形词（video/page 变体）', () => {
    const videoBm = createBookmarkMemoryItem({
      ownerId: OWNER,
      sourceLocalProfileId: PROFILE,
      payload: {
        title: 'Cooking tips channel',
        url: 'https://video.example/watch/cooking-tips',
        domain: 'video.example'
      }
    })
    const pageBm = createBookmarkMemoryItem({
      ownerId: OWNER,
      sourceLocalProfileId: PROFILE,
      payload: {
        title: 'Pricing page draft',
        url: 'https://docs.example.com/pricing',
        domain: 'docs.example.com'
      }
    })
    const videoParsed = parseRecallClue('the video about cooking tips', { nowMs: NOW_MS })
    // 弱 page 不撑类型；用 website 强表面测类型桥接
    const pageParsed = parseRecallClue('the website about pricing draft', { nowMs: NOW_MS })
    expect(videoParsed.objectTypes).toEqual(['video'])
    expect(pageParsed.objectTypes).toEqual(['page'])

    expect(buildFilterClueFromParsed(videoParsed)).toBe('cooking tips')
    expect(buildFilterClueFromParsed(pageParsed)).toBe('pricing draft')
    expect(pickPostingLookupTokensFromParsed(videoParsed)).toEqual(
      expect.arrayContaining(['cooking', 'tips', 'video'])
    )
    expect(pickPostingLookupTokensFromParsed(pageParsed)).toEqual(
      expect.arrayContaining(['pricing', 'draft', 'page'])
    )

    const videoDoc = new Set(extractDocumentIndexTokens(videoBm))
    const pageDoc = new Set(extractDocumentIndexTokens(pageBm))
    expect(pickPostingLookupTokensFromParsed(videoParsed).some(t => videoDoc.has(t))).toBe(true)
    expect(pickPostingLookupTokensFromParsed(pageParsed).some(t => pageDoc.has(t))).toBe(true)

    // 仅类型桥接：content 与文档无交，objectType 词面可交
    const typeOnlyBridge = createBookmarkMemoryItem({
      ownerId: OWNER,
      sourceLocalProfileId: PROFILE,
      payload: {
        title: 'Weekly digest',
        url: 'https://video.example/watch/abc',
        domain: 'video.example'
      }
    })
    const typeOnlyDoc = new Set(extractDocumentIndexTokens(typeOnlyBridge))
    expect(
      pickPostingLookupTokens(buildFilterClueFromParsed(videoParsed)).some(t => typeOnlyDoc.has(t))
    ).toBe(false)
    expect(pickPostingLookupTokensFromParsed(videoParsed).some(t => typeOnlyDoc.has(t))).toBe(true)

    // 分词隔离：content「tidy-up」与类型 canonical「page」分别分词，拼句不得吞掉 content 侧 token
    const hyphenParsed = parseRecallClue('the website about tidy-up tips', { nowMs: NOW_MS })
    expect(hyphenParsed.objectTypes).toEqual(['page'])
    const contentOnly = pickPostingLookupTokens(buildFilterClueFromParsed(hyphenParsed))
    const separate = pickPostingLookupTokensFromParsed(hyphenParsed)
    expect(separate).toEqual(expect.arrayContaining(['page']))
    // content 侧有的 token，分别并集后仍须保留（拼成一句可能改写 hyphen 折词）
    for (const token of contentOnly) {
      expect(separate).toContain(token)
    }
  })
})

describe('memoryItemInTimeRange / objectType', () => {
  it('按 createdAt / lastOpenedAt 判断时间窗', () => {
    const parsed = parseRecallClue('yesterday poem', { nowMs: NOW_MS })
    const inRange = createTextExcerptMemoryItem({
      ownerId: OWNER,
      sourceLocalProfileId: PROFILE,
      now: () => '2026-07-27T08:00:00.000Z',
      payload: {
        selectedText: 'Li Bai poem',
        sourceUrl: 'https://poem.example/li',
        pageTitle: 'Li Bai'
      }
    })
    const outOfRange = createTextExcerptMemoryItem({
      ownerId: OWNER,
      sourceLocalProfileId: PROFILE,
      now: () => '2026-07-20T08:00:00.000Z',
      payload: {
        selectedText: 'Li Bai poem',
        sourceUrl: 'https://poem.example/old',
        pageTitle: 'Old poem'
      }
    })

    expect(parsed.timeRange).toBeDefined()
    expect(memoryItemInTimeRange(inRange, parsed.timeRange!)).toBe(true)
    expect(memoryItemInTimeRange(outOfRange, parsed.timeRange!)).toBe(false)
  })

  it('tags slug 或正文含类型词可匹配 objectType', () => {
    const tagged = createBookmarkMemoryItem({
      ownerId: OWNER,
      sourceLocalProfileId: PROFILE,
      payload: { title: 'Note', url: 'https://example.com/a' },
      clues: { tags: ['poem'] }
    })
    const titled = createBookmarkMemoryItem({
      ownerId: OWNER,
      sourceLocalProfileId: PROFILE,
      payload: { title: 'Li Bai poem', url: 'https://example.com/b' }
    })

    expect(memoryItemMatchesObjectType(tagged, 'poem')).toBe(true)
    expect(memoryItemMatchesObjectType(titled, 'poem')).toBe(true)
  })

  it('clip 仅线索侧认 video；标题/关键词里的 clip 不作条目证据', () => {
    const clipTitled = createTextExcerptMemoryItem({
      ownerId: OWNER,
      sourceLocalProfileId: PROFILE,
      payload: {
        selectedText: 'Retries without a stable request key',
        sourceUrl: 'https://linear.app/blog/x',
        pageTitle: 'Perf checklist: clip 1201',
        domain: 'linear.app'
      },
      clues: { keywords: ['clip'] }
    })
    const youtube = createBookmarkMemoryItem({
      ownerId: OWNER,
      sourceLocalProfileId: PROFILE,
      payload: {
        title: 'Design critique rituals',
        url: 'https://www.youtube.com/watch?v=abc',
        domain: 'youtube.com'
      },
      clues: { tags: ['video'], keywords: ['video', 'youtube', 'watch', 'clip'] }
    })

    expect(parseRecallClue('that clip I saved', { nowMs: NOW_MS }).objectTypes).toEqual(['video'])
    expect(memoryItemMatchesObjectType(clipTitled, 'video')).toBe(false)
    expect(memoryItemMatchesObjectType(youtube, 'video')).toBe(true)

    const result = recallByKeywordWithParsedClue([clipTitled, youtube], 'video', {
      nowMs: NOW_MS
    })
    const ids = [result.topPick, ...result.alsoPossible].filter(Boolean).map(m => m!.item.id)
    expect(ids).toContain(youtube.id)
    expect(ids).not.toContain(clipTitled.id)
  })
})

describe('applyParsedClueScoreBoosts', () => {
  it('时间窗内条目不再靠时间软加成（已硬过滤）；类型仍可加成', () => {
    // 动词绑 saved + 日历级 yesterday → high 硬筛；裸 yesterday 走 ambiguous 软排（J7）
    const parsed = parseRecallClue('yesterday saved Li Bai poem', { nowMs: NOW_MS })
    expect(parsed.timeRange?.field).toBe('saved')
    expect(parsed.timeConfidence).toBe('high')
    const item = createTextExcerptMemoryItem({
      ownerId: OWNER,
      sourceLocalProfileId: PROFILE,
      now: () => '2026-07-27T10:00:00.000Z',
      payload: {
        selectedText: 'Li Bai poem',
        sourceUrl: 'https://poem.example/x',
        pageTitle: 'poem'
      }
    })
    const boosted = applyParsedClueScoreBoosts(
      { item, score: 20, matchedFields: ['textExcerpt'] },
      parsed
    )
    expect(boosted.score).toBe(20 + RECALL_ORCHESTRATION_OBJECT_TYPE_BOOST)
  })

  it('零分不加结构化加成', () => {
    const parsed = parseRecallClue('yesterday poem', { nowMs: NOW_MS })
    const item = createTextExcerptMemoryItem({
      ownerId: OWNER,
      sourceLocalProfileId: PROFILE,
      now: () => '2026-07-27T10:00:00.000Z',
      payload: {
        selectedText: 'irrelevant',
        sourceUrl: 'https://poem.example/y',
        pageTitle: 'poem'
      }
    })
    const boosted = applyParsedClueScoreBoosts({ item, score: 0, matchedFields: [] }, parsed)
    expect(boosted.score).toBe(0)
  })
})

describe('recallByKeywordWithParsedClue', () => {
  it('剥离时间词后靠内容词命中，且窗内条目压过窗外同内容', () => {
    const inRange = createTextExcerptMemoryItem({
      ownerId: OWNER,
      sourceLocalProfileId: PROFILE,
      now: () => '2026-07-27T09:00:00.000Z',
      payload: {
        selectedText: 'Li Bai poem',
        sourceUrl: 'https://poem.example/new',
        pageTitle: 'poem'
      }
    })
    const outOfRange = createTextExcerptMemoryItem({
      ownerId: OWNER,
      sourceLocalProfileId: PROFILE,
      now: () => '2026-06-01T09:00:00.000Z',
      payload: {
        selectedText: 'Li Bai poem',
        sourceUrl: 'https://poem.example/old',
        pageTitle: 'poem'
      }
    })

    const result = recallByKeywordWithParsedClue(
      [outOfRange, inRange],
      'yesterday saved a poem about Li Bai',
      { nowMs: NOW_MS }
    )

    expect(result.outcome).toBe('top_pick')
    expect(result.topPick?.item.id).toBe(inRange.id)
    expect(result.clue).toBe('yesterday saved a poem about Li Bai')
  })

  it('纯关键词线索行为不劣于旧 recallByKeyword（同 Top）', () => {
    const item = createBookmarkMemoryItem({
      ownerId: OWNER,
      sourceLocalProfileId: PROFILE,
      payload: {
        title: 'Cloudflare Workers Guide',
        url: 'https://developers.cloudflare.com/workers/'
      }
    })
    const clue = 'Cloudflare Workers'
    const orchestrated = recallByKeywordWithParsedClue([item], clue, { nowMs: NOW_MS })
    const baseline = recallByKeyword([item], clue, { nowMs: NOW_MS })
    expect(orchestrated.topPick?.item.id).toBe(baseline.topPick?.item.id)
    expect(orchestrated.outcome).toBe(baseline.outcome)
  })

  it('The recently collected bookmark → 近因书签邻域（不搜 collected）', () => {
    const recent = createBookmarkMemoryItem({
      ownerId: OWNER,
      sourceLocalProfileId: PROFILE,
      now: () => '2026-07-28T10:00:00.000Z',
      payload: {
        title: 'Interview notes on X',
        url: 'https://x.com/example/status/1'
      }
    })
    const older = createBookmarkMemoryItem({
      ownerId: OWNER,
      sourceLocalProfileId: PROFILE,
      now: () => '2026-07-20T10:00:00.000Z',
      payload: {
        title: 'Older bookmark',
        url: 'https://example.com/old'
      }
    })
    const excerpt = createTextExcerptMemoryItem({
      ownerId: OWNER,
      sourceLocalProfileId: PROFILE,
      now: () => '2026-07-28T11:00:00.000Z',
      payload: {
        selectedText: 'collected thoughts',
        sourceUrl: 'https://blog.example/collected',
        pageTitle: 'collected'
      }
    })

    const result = recallByKeywordWithParsedClue(
      [older, excerpt, recent],
      'The recently collected bookmark',
      { nowMs: NOW_MS }
    )

    expect(result.outcome).toBe('top_pick')
    expect(result.topPick?.item.id).toBe(recent.id)
    expect(result.topPick?.item.id).not.toBe(excerpt.id)
    expect(result.alsoPossible.every(match => match.item.type === 'bookmark')).toBe(true)
  })

  it('just saved bookmarks：按 Chrome dateAdded 近因，不按灌库时刻', () => {
    const recentlyStarred = createBookmarkMemoryItem({
      ownerId: OWNER,
      sourceLocalProfileId: PROFILE,
      now: () => '2026-07-28T11:00:00.000Z',
      payload: {
        title: '码良 on X: 面试官…',
        url: 'https://x.com/cxjwin/status/2090241406707065055',
        chromeCreatedAt: '2026-07-28T10:30:00.000Z'
      }
    })
    // 老书签：灌库时刻很新，但 Chrome 星标很久以前
    const oldChromeButFreshIngest = createBookmarkMemoryItem({
      ownerId: OWNER,
      sourceLocalProfileId: PROFILE,
      now: () => '2026-07-28T11:59:00.000Z',
      payload: {
        title: 'HTML Standard',
        url: 'https://html.spec.whatwg.org/',
        chromeCreatedAt: '2020-01-01T00:00:00.000Z'
      }
    })

    const result = recallByKeywordWithParsedClue(
      [oldChromeButFreshIngest, recentlyStarred],
      'just saved bookmarks',
      { nowMs: NOW_MS }
    )

    expect(result.outcome).toBe('top_pick')
    expect(result.topPick?.item.id).toBe(recentlyStarred.id)
    expect(result.alsoPossible.every(m => m.item.id !== oldChromeButFreshIngest.id)).toBe(true)
  })

  it('just saved → 无类型也出近因邻域（最新优先）', () => {
    const recentBookmark = createBookmarkMemoryItem({
      ownerId: OWNER,
      sourceLocalProfileId: PROFILE,
      now: () => '2026-07-28T10:00:00.000Z',
      payload: {
        title: 'Interview notes on X',
        url: 'https://x.com/example/status/2'
      }
    })
    const newerExcerpt = createTextExcerptMemoryItem({
      ownerId: OWNER,
      sourceLocalProfileId: PROFILE,
      now: () => '2026-07-28T11:00:00.000Z',
      payload: {
        selectedText: 'a saved line',
        sourceUrl: 'https://blog.example/line',
        pageTitle: 'Blog'
      }
    })
    const old = createBookmarkMemoryItem({
      ownerId: OWNER,
      sourceLocalProfileId: PROFILE,
      now: () => '2026-06-01T10:00:00.000Z',
      payload: {
        title: 'Ancient',
        url: 'https://example.com/ancient'
      }
    })

    const result = recallByKeywordWithParsedClue(
      [old, recentBookmark, newerExcerpt],
      'just saved',
      {
        nowMs: NOW_MS
      }
    )

    expect(result.outcome).toBe('top_pick')
    expect(result.topPick?.item.id).toBe(newerExcerpt.id)
    expect(result.alsoPossible.some(match => match.item.id === recentBookmark.id)).toBe(true)
    expect(result.topPick?.item.id).not.toBe(old.id)
  })

  it('附注指向且条目有 note 时更易胜出', () => {
    const withNote = createBookmarkMemoryItem({
      ownerId: OWNER,
      sourceLocalProfileId: PROFILE,
      now: () => '2026-07-27T10:00:00.000Z',
      payload: { title: 'deploy guide', url: 'https://docs.example/deploy' },
      clues: { note: 'my note: deploy is great' }
    })
    const withoutNote = createBookmarkMemoryItem({
      ownerId: OWNER,
      sourceLocalProfileId: PROFILE,
      now: () => '2026-07-27T09:00:00.000Z',
      payload: { title: 'deploy mirror', url: 'https://mirror.example/deploy' }
    })

    const result = recallByKeywordWithParsedClue(
      [withoutNote, withNote],
      'yesterday my note about deploy',
      { nowMs: NOW_MS }
    )
    expect(result.topPick?.item.id).toBe(withNote.id)
  })

  it('对象类型 tags 可获得类型加成', () => {
    const parsed = parseRecallClue('article', { nowMs: NOW_MS })
    const item = createBookmarkMemoryItem({
      ownerId: OWNER,
      sourceLocalProfileId: PROFILE,
      payload: { title: 'some article', url: 'https://blog.example/a' },
      clues: { tags: ['article'] }
    })
    const boosted = applyParsedClueScoreBoosts(
      { item, score: 20, matchedFields: ['title'] },
      parsed
    )
    expect(boosted.score).toBe(20 + RECALL_ORCHESTRATION_OBJECT_TYPE_BOOST)
  })

  it('有 timeRange 时窗外同类：硬筛空后 soft reopen 明示放宽（C2），无时间仍可出', () => {
    const outOfRange = createBookmarkMemoryItem({
      ownerId: OWNER,
      sourceLocalProfileId: PROFILE,
      now: () => '2026-06-01T09:00:00.000Z',
      payload: {
        title: 'Some youtube video',
        url: 'https://www.youtube.com/watch?v=REwnP79bbXo'
      },
      clues: { tags: ['video'] }
    })

    const yesterdayClue = 'The video I watched yesterday'
    const yesterdayParsed = parseRecallClue(yesterdayClue, { nowMs: NOW_MS, timeZone: 'UTC' })
    expect(yesterdayParsed.timeRange?.label).toBe('yesterday')
    expect(yesterdayParsed.timeConfidence).toBe('high')
    const yesterday = recallByKeywordWithParsedClue([outOfRange], yesterdayClue, {
      nowMs: NOW_MS,
      parsed: yesterdayParsed
    })
    // 窗内硬空 → soft reopen 出卡并降 timeConfidence；禁止冒充窗内硬命中
    expect(yesterday.parsed?.timeConfidence).toBe('low')
    expect(yesterday.outcome).not.toBe('no_match')
    expect(yesterday.topPick?.item.id ?? yesterday.alsoPossible[0]?.item.id).toBe(outOfRange.id)

    const todayClue = 'The videos I watched today'
    const todayParsed = parseRecallClue(todayClue, { nowMs: NOW_MS, timeZone: 'UTC' })
    expect(todayParsed.timeRange?.label).toBe('today')
    const today = recallByKeywordWithParsedClue([outOfRange], todayClue, {
      nowMs: NOW_MS,
      parsed: todayParsed
    })
    expect(today.parsed?.timeConfidence).toBe('low')
    expect(today.outcome).not.toBe('no_match')

    const noTime = recallByKeywordWithParsedClue([outOfRange], 'videos', { nowMs: NOW_MS })
    expect(parseRecallClue('videos', { nowMs: NOW_MS }).timeRange).toBeUndefined()
    expect(noTime.outcome).not.toBe('no_match')
    expect(noTime.topPick?.item.id ?? noTime.alsoPossible[0]?.item.id).toBe(outOfRange.id)
  })

  it('low 置信时间不硬空：窗外仍可因字面进邻域（ADR-011）', () => {
    // NOW=2026-07-28；a_while_ago ≈ 3–30 日前 → 窗外用更旧条目
    const outOfRange = createBookmarkMemoryItem({
      ownerId: OWNER,
      sourceLocalProfileId: PROFILE,
      now: () => '2026-01-15T09:00:00.000Z',
      payload: {
        title: 'Postgres EXPLAIN deep dive',
        url: 'https://www.postgresql.org/docs/current/using-explain.html'
      },
      clues: { tags: ['article'] }
    })

    const clue = 'something about postgres explain from a while ago'
    const parsed = parseRecallClue(clue, { nowMs: NOW_MS })
    expect(parsed.timeRange?.label).toBe('a_while_ago')
    expect(parsed.timeConfidence).toBe('low')
    expect(memoryItemInTimeRange(outOfRange, parsed.timeRange!)).toBe(false)

    const result = recallByKeywordWithParsedClue([outOfRange], clue, { nowMs: NOW_MS })
    expect(result.outcome).not.toBe('no_match')
    expect(result.topPick?.item.id ?? result.alsoPossible[0]?.item.id).toBe(outOfRange.id)
  })

  it('lastOpenedAt 落在时间窗内也算命中（watched）', () => {
    const item = createBookmarkMemoryItem({
      ownerId: OWNER,
      sourceLocalProfileId: PROFILE,
      now: () => '2026-06-01T09:00:00.000Z',
      payload: {
        title: 'Opened yesterday video',
        url: 'https://www.youtube.com/watch?v=opened'
      },
      clues: {
        tags: ['video'],
        lastOpenedAt: '2026-07-27T15:00:00.000Z'
      }
    })
    const result = recallByKeywordWithParsedClue([item], 'The video I watched yesterday', {
      nowMs: NOW_MS
    })
    expect(result.outcome).not.toBe('no_match')
    expect(result.topPick?.item.id ?? result.alsoPossible[0]?.item.id).toBe(item.id)
  })

  it('literal WWII in title is recallable without topic seed', () => {
    const raw = createBookmarkMemoryItem({
      ownerId: OWNER,
      sourceLocalProfileId: PROFILE,
      payload: {
        title: 'WWII documentary video — BBC News',
        url: 'https://www.youtube.com/watch?v=wwii-doc'
      }
    })
    // 类型硬门靠标题词面 video；禁止 host 表；主题仍靠标题字面 WWII（无 topic seed）
    const item = {
      ...raw,
      clues: { ...raw.clues, title: 'WWII documentary video — BBC News', tags: [] }
    }
    expect(item.clues.tags).not.toContain('video')
    expect(memoryItemMatchesObjectType(item, 'video')).toBe(true)
    expect(item.clues.keywords).not.toEqual(expect.arrayContaining(['wwii']))

    const english = recallByKeywordWithParsedClue([item], 'wwii related video', {
      nowMs: NOW_MS
    })
    expect(english.outcome).not.toBe('no_match')
    expect(english.topPick?.item.id ?? english.alsoPossible[0]?.item.id).toBe(item.id)
  })

  it('literal Changchun in title is recallable without economy topic seed', () => {
    const raw = createBookmarkMemoryItem({
      ownerId: OWNER,
      sourceLocalProfileId: PROFILE,
      payload: {
        title: 'Will Changchun become a bankrupt capital city as growth slows? video report',
        url: 'https://www.youtube.com/watch?v=_weXNUQ5NS4'
      }
    })
    const item = {
      ...raw,
      clues: {
        ...raw.clues,
        title: 'Will Changchun become a bankrupt capital city as growth slows? video report',
        tags: []
      }
    }
    expect(memoryItemMatchesObjectType(item, 'video')).toBe(true)
    const result = recallByKeywordWithParsedClue([item], 'changchun city video', {
      nowMs: NOW_MS
    })
    expect(result.outcome).not.toBe('no_match')
    expect(result.topPick?.item.id ?? result.alsoPossible[0]?.item.id).toBe(item.id)
  })

  it('零锚点助手发令（play songs I like）无歌类痕迹 → 诚实 no_match', () => {
    const noise = createBookmarkMemoryItem({
      ownerId: OWNER,
      sourceLocalProfileId: PROFILE,
      payload: {
        title: 'Notes on gardening tips',
        url: 'https://www.smithsonianmag.com/probe/excerpt/21'
      }
    })
    const result = recallByKeywordWithParsedClue(
      [noise],
      'play some songs I like from my playlist',
      { nowMs: NOW_MS }
    )
    expect(result.outcome).toBe('no_match')
    expect(result.topPick).toBeNull()
  })

  it('零锚点：bored / recommend movie → 诚实 no_match（禁当推荐引擎）', () => {
    const noise = createBookmarkMemoryItem({
      ownerId: OWNER,
      sourceLocalProfileId: PROFILE,
      payload: {
        title: 'Font pairing ideas for editorial sites',
        url: 'https://www.typewolf.com/tips/font-pairing-editorial'
      }
    })
    const video = createBookmarkMemoryItem({
      ownerId: OWNER,
      sourceLocalProfileId: PROFILE,
      payload: {
        title: 'Design critique rituals',
        url: 'https://www.youtube.com/watch?v=yivenoDesignCritique01'
      },
      clues: { tags: ['video'] }
    })
    expect(
      recallByKeywordWithParsedClue([noise, video], 'i feel bored pick something fun for me', {
        nowMs: NOW_MS
      }).outcome
    ).toBe('no_match')
    expect(
      recallByKeywordWithParsedClue(
        [noise, video],
        'recommend a good movie I should watch tonight',
        { nowMs: NOW_MS }
      ).outcome
    ).toBe('no_match')
  })

  it('being bored：标题含同词的书签须命中（bored 不得当弱偏好剥光主题）', () => {
    const target = createBookmarkMemoryItem({
      ownerId: OWNER,
      sourceLocalProfileId: PROFILE,
      payload: {
        title: 'The joy of being bored',
        url: 'https://aeon.co/essays/the-joy-of-being-bored',
        domain: 'aeon.co'
      }
    })
    const noise = createBookmarkMemoryItem({
      ownerId: OWNER,
      sourceLocalProfileId: PROFILE,
      payload: {
        title: 'Font pairing ideas for editorial sites',
        url: 'https://www.typewolf.com/tips/font-pairing-editorial'
      }
    })
    const result = recallByKeywordWithParsedClue([noise, target], 'being bored', {
      nowMs: NOW_MS
    })
    expect(result.outcome).toBe('top_pick')
    expect(result.topPick?.item.id).toBe(target.id)
  })

  it('i feel bored：情绪词按正常召回，库有 boredom 标题可命中', () => {
    // 不再把 bored 单列剥掉；发令句若残留有效内容词则按正常召回处理
    const boredom = createBookmarkMemoryItem({
      ownerId: OWNER,
      sourceLocalProfileId: PROFILE,
      payload: {
        title: 'The joy of being bored',
        url: 'https://aeon.co/essays/the-joy-of-being-bored',
        domain: 'aeon.co'
      }
    })
    const result = recallByKeywordWithParsedClue([boredom], 'i feel bored', {
      nowMs: NOW_MS
    })
    expect(result.outcome).toBe('top_pick')
    expect(result.topPick?.item.id).toBe(boredom.id)
  })

  it('非找回生活助手：天气 / 点餐 → no_match；有记忆锚的 weather 线索仍可扫', () => {
    const attention = createBookmarkMemoryItem({
      ownerId: OWNER,
      sourceLocalProfileId: PROFILE,
      payload: {
        title: 'The Attention Economy Is a Lie',
        url: 'https://www.theatlantic.com/yiveno-probe/attention-economy-myth/'
      }
    })
    const cooking = createBookmarkMemoryItem({
      ownerId: OWNER,
      sourceLocalProfileId: PROFILE,
      payload: {
        title: 'campfire cooking (#330)',
        url: 'https://www.bbc.com/probe/329'
      }
    })
    const weatherArticle = createBookmarkMemoryItem({
      ownerId: OWNER,
      sourceLocalProfileId: PROFILE,
      payload: {
        title: 'Climate weather patterns research notes',
        url: 'https://www.nature.com/articles/weather-patterns-probe'
      }
    })
    expect(
      recallByKeywordWithParsedClue(
        [attention, cooking],
        'what is the weather going to be like tomorrow',
        { nowMs: NOW_MS }
      ).outcome
    ).toBe('no_match')
    expect(
      recallByKeywordWithParsedClue([attention, cooking], 'order me some pizza for dinner', {
        nowMs: NOW_MS
      }).outcome
    ).toBe('no_match')
    const savedWeather = recallByKeywordWithParsedClue(
      [weatherArticle],
      'weather patterns article I saved',
      { nowMs: NOW_MS }
    )
    expect(savedWeather.outcome).not.toBe('no_match')
    expect(savedWeather.topPick?.item.id ?? savedWeather.alsoPossible[0]?.item.id).toBe(
      weatherArticle.id
    )
  })

  it('非找回：摘要 / 行程 / 写码 → no_match；有记忆锚仍可扫', () => {
    const hiking = createBookmarkMemoryItem({
      ownerId: OWNER,
      sourceLocalProfileId: PROFILE,
      payload: {
        title: 'Notes on weekend hiking trails',
        url: 'https://www.example.com/probe/hiking'
      }
    })
    const promises = createBookmarkMemoryItem({
      ownerId: OWNER,
      sourceLocalProfileId: PROFILE,
      payload: {
        title: 'Using promises - JavaScript | MDN',
        url: 'https://developer.mozilla.org/en-US/docs/Web/JavaScript/Guide/Using_promises'
      }
    })
    const newsClip = createBookmarkMemoryItem({
      ownerId: OWNER,
      sourceLocalProfileId: PROFILE,
      payload: {
        title: 'Latest news roundup I clipped',
        url: 'https://www.example.com/probe/news-roundup'
      }
    })
    expect(
      recallByKeywordWithParsedClue(
        [hiking, promises, newsClip],
        'summarize the latest news for me',
        {
          nowMs: NOW_MS
        }
      ).outcome
    ).toBe('no_match')
    expect(
      recallByKeywordWithParsedClue([hiking, promises], 'plan a weekend trip to seattle for me', {
        nowMs: NOW_MS
      }).outcome
    ).toBe('no_match')
    expect(
      recallByKeywordWithParsedClue(
        [hiking, promises],
        'write a python script that renames my files',
        { nowMs: NOW_MS }
      ).outcome
    ).toBe('no_match')
    const savedNews = recallByKeywordWithParsedClue([newsClip], 'latest news roundup I saved', {
      nowMs: NOW_MS
    })
    expect(savedNews.outcome).not.toBe('no_match')
    expect(savedNews.topPick?.item.id ?? savedNews.alsoPossible[0]?.item.id).toBe(newsClip.id)
  })

  it('just saved + contentTerms：旧库同词命中被 high 硬窗排除', () => {
    const recentI18n = createTextExcerptMemoryItem({
      ownerId: OWNER,
      sourceLocalProfileId: PROFILE,
      now: () => '2026-07-27T18:00:00.000Z',
      payload: {
        selectedText: 'i18n plural rules for ICU messages',
        sourceUrl: 'https://docs.example/i18n-recent',
        pageTitle: 'i18n recent'
      }
    })
    const oldI18n = createTextExcerptMemoryItem({
      ownerId: OWNER,
      sourceLocalProfileId: PROFILE,
      now: () => '2025-01-01T12:00:00.000Z',
      payload: {
        selectedText: 'i18n plural rules archived notes',
        sourceUrl: 'https://docs.example/i18n-old',
        pageTitle: 'i18n old'
      }
    })

    const result = recallByKeywordWithParsedClue(
      [oldI18n, recentI18n],
      'just saved something about i18n',
      { nowMs: NOW_MS }
    )

    const ids = [
      ...(result.topPick ? [result.topPick.item.id] : []),
      ...result.alsoPossible.map(m => m.item.id)
    ]
    expect(ids).toContain(recentI18n.id)
    expect(ids).not.toContain(oldI18n.id)
  })
})

describe('RecallResult.topic 字段（Gap 3）', () => {
  it('parsed.topic 存在 → RecallResult.topic 填充 TopicDescriptor（含 displayName + tokens）', () => {
    const items = [
      createBookmarkMemoryItem({
        ownerId: OWNER,
        sourceLocalProfileId: PROFILE,
        payload: { title: 'Model 3 review', url: 'https://example.com/model3' }
      })
    ]
    const result = recallByKeywordWithParsedClue(items, 'Model 3 review', { nowMs: NOW_MS })
    expect(result.topic).toBeDefined()
    // displayName = terms.join(' ')，取自 effectiveContentTermsForRecall（经泛词过滤）
    expect(result.topic!.displayName).toBeTruthy()
    expect(typeof result.topic!.displayName).toBe('string')
    expect(result.topic!.tokens.length).toBeGreaterThan(0)
    // TopicDescriptor 是窄子集：不含 source / strength 等管线内部字段
    expect('source' in (result.topic as object)).toBe(false)
    expect('strength' in (result.topic as object)).toBe(false)
  })

  it('parsed.topic 不存在 → RecallResult.topic 不出现（无 undefined）', () => {
    const items = [
      createBookmarkMemoryItem({
        ownerId: OWNER,
        sourceLocalProfileId: PROFILE,
        payload: { title: 'article', url: 'https://example.com/a' }
      })
    ]
    // 无内容词的 clue（泛词）：无 topic
    const result = recallByKeywordWithParsedClue(items, 'a thing I saved before', { nowMs: NOW_MS })
    expect('topic' in result).toBe(false)
    expect(result.topic).toBeUndefined()
  })

  it('空白 items 库 → RecallResult.topic 仍填充（当 parsed.topic 存在时）', () => {
    const items: ReturnType<typeof createBookmarkMemoryItem>[] = []
    const result = recallByKeywordWithParsedClue(items, 'something about Model 3', {
      nowMs: NOW_MS
    })
    // 空白库走 constraint neighborhood 或关键词路径 → outcome=no_match，但 topic 字段存在
    expect(result.topic).toBeDefined()
    expect(result.topic!.tokens.length).toBeGreaterThan(0)
  })

  it('noteHint only（weak topic）→ topic.displayName 为弱主题占位符', () => {
    const result = recallByKeywordWithParsedClue([], 'page I left a note on', { nowMs: NOW_MS })
    // noteHint only → terms=[] → weak topic 占位符
    expect(result.topic?.displayName).toBe('(weak topic)')
    expect(result.topic?.tokens).toEqual([])
  })

  it('injectTopic：topic 字段仅含 displayName + tokens（TopicDescriptor 窄子集）', () => {
    const parsedWithTopic: ParsedRecallClue = {
      raw: 'model 3',
      topic: { terms: ['model', '3'], source: 'content', strength: 'strong' },
      contentTerms: ['model', '3'],
      confidence: 'high'
    }
    const mockResult = {
      outcome: 'top_pick' as const,
      topPick: null,
      alsoPossible: [],
      totalRankedCount: 0,
      clue: 'model 3'
    }
    const result = injectTopic(mockResult, parsedWithTopic)
    expect(Object.keys(result.topic!).sort()).toEqual(['displayName', 'tokens'])
    expect(result.topic!.displayName).toBe('model 3')
    expect(result.topic!.tokens).toEqual(['model', '3'])
  })

  it('injectTopic：parsed.topic 不存在时不输出 topic 字段', () => {
    const parsedNoTopic: ParsedRecallClue = {
      raw: 'thing',
      contentTerms: [],
      confidence: 'low'
    }
    const mockResult = {
      outcome: 'no_match' as const,
      topPick: null,
      alsoPossible: [],
      totalRankedCount: 0,
      clue: 'thing'
    }
    const result = injectTopic(mockResult, parsedNoTopic)
    expect('topic' in result).toBe(false)
  })
})

describe('recall-d2 · generic-only 假阳性门（orchestrate）', () => {
  it('atomic bomb movie review：仅 Weekly review 拦、Oppenheimer Film Review 过', () => {
    const weekly = createTextExcerptMemoryItem({
      ownerId: OWNER,
      sourceLocalProfileId: PROFILE,
      payload: {
        selectedText: 'This week: popup empty-state tiers and vault browse.',
        sourceUrl: 'https://notes.example.com/weekly-review',
        pageTitle: 'Weekly review'
      }
    })
    const oppenheimer = createTextExcerptMemoryItem({
      ownerId: OWNER,
      sourceLocalProfileId: PROFILE,
      payload: {
        selectedText:
          'A powerful drama about the atomic bomb and Oppenheimer during the Manhattan Project.',
        sourceUrl: 'https://www.rottentomatoes.com/m/oppenheimer_2023',
        pageTitle: 'Oppenheimer (2023) | Rotten Tomatoes'
      }
    })
    const clue = 'atomic bomb movie review'
    const parsed: ParsedRecallClue = {
      raw: clue,
      contentTerms: ['atomic', 'bomb', 'movie', 'review'],
      confidence: 'high'
    }
    const result = recallByKeywordWithParsedClue([weekly, oppenheimer], clue, {
      parsed,
      nowMs: NOW_MS
    })
    const ranked = [
      ...(result.topPick ? [result.topPick.item.id] : []),
      ...result.alsoPossible.map(match => match.item.id)
    ]
    expect(ranked).toContain(oppenheimer.id)
    expect(ranked).not.toContain(weekly.id)
  })
})
