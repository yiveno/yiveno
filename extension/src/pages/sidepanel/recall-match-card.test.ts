import { describe, expect, it } from 'vitest'

import { buildBehaviorDomainMemoryItem } from '@/core/behavior/build-behavior-domain-memory-item'
import {
  createBookmarkMemoryItem,
  createTextExcerptMemoryItem
} from '@/core/memory/create-memory-item'
import type { RecallMatch } from '@/core/recall/recall-result'
import type { TranslateFn } from '@/core/i18n/translate'
import { toRecallMatchCard } from '@/pages/sidepanel/recall-match-card'

const baseContext = {
  ownerId: '11111111-1111-4111-8111-111111111111',
  sourceLocalProfileId: '22222222-2222-4222-8222-222222222222',
  now: () => '2026-07-22T06:00:00.000Z'
}

const detailPageUrl = 'chrome-extension://test/detail.html'

/** 单测用：返回 key 或 key:arg 便于断言 duplicate / saved 文案分支。 */
const mockT: TranslateFn = (key, ...args) => (args.length > 0 ? `${key}:${args.join(',')}` : key)

function bookmarkMatch(url = 'https://example.com/doc'): RecallMatch {
  return {
    item: createBookmarkMemoryItem({
      ...baseContext,
      payload: { title: 'Bookmark title', url }
    }),
    score: 30,
    matchedFields: ['title', 'url']
  }
}

function excerptMatch(text = 'Selected passage'): RecallMatch {
  return {
    item: createTextExcerptMemoryItem({
      ...baseContext,
      payload: {
        selectedText: text,
        sourceUrl: 'https://example.com/a',
        pageTitle: 'Page',
        domain: 'example.com'
      },
      clues: { note: 'my note' }
    }),
    score: 25,
    matchedFields: ['textExcerpt', 'note']
  }
}

describe('toRecallMatchCard', () => {
  it('书签 → itemKind bookmark；url=详情；sourceUrl=原文', () => {
    const match = bookmarkMatch()
    const card = toRecallMatchCard(match, 'react hooks', mockT, { detailPageUrl })

    expect(card.itemKind).toBe('bookmark')
    expect(card.title).toBeTruthy()
    expect(card.url).toContain('detail.html')
    expect(card.url).toContain(`id=${match.item.id}`)
    expect(card.url).toContain('type=bookmark')
    expect(card.sourceUrl).toBe('https://example.com/doc')
    expect(card.reasonCodes).toEqual(['title', 'url'])
    expect(card.telemetryRank).toBeUndefined()
  })

  it('摘录 url=详情，并透传 sourceUrl', () => {
    const card = toRecallMatchCard(excerptMatch(), 'passage', mockT, { detailPageUrl })

    expect(card.url).toContain('detail.html')
    expect(card.url).toContain('type=excerpt')
    expect(card.sourceUrl).toBe('https://example.com/a')
  })

  it('摘录 → itemKind text_excerpt，附注与高亮字段透传', () => {
    const card = toRecallMatchCard(excerptMatch(), 'passage', mockT, { detailPageUrl })

    expect(card.itemKind).toBe('text_excerpt')
    expect(card.note).toBe('my note')
    expect(card.noteParts.length).toBeGreaterThan(0)
    expect(card.reasonLine).toBeTruthy()
  })

  it('telemetryRank 与 rank 选项对齐', () => {
    const card = toRecallMatchCard(bookmarkMatch(), 'clue', mockT, {
      detailPageUrl,
      rank: 2
    })

    expect(card.telemetryRank).toBe(2)
  })

  it('duplicateGroup≥2：展示集合文案并递归映射 siblings', () => {
    const representative = excerptMatch('main excerpt')
    const sibling = excerptMatch('sibling excerpt')
    const match: RecallMatch = {
      ...representative,
      duplicateGroup: {
        totalCount: 2,
        siblings: [sibling]
      }
    }

    const card = toRecallMatchCard(match, 'excerpt clue', mockT, { detailPageUrl })

    expect(card.duplicateTotalCount).toBe(2)
    expect(card.duplicateLabel).toBe('popup_duplicate_group_excerpt:2')
    expect(card.siblings).toHaveLength(1)
    expect(card.siblings?.[0]?.id).toBe(sibling.item.id)
    expect(card.siblings?.[0]?.siblings).toBeUndefined()
  })

  it('书签 duplicate 用 bookmark 集合文案', () => {
    const match: RecallMatch = {
      ...bookmarkMatch(),
      duplicateGroup: { totalCount: 3, siblings: [] }
    }

    const card = toRecallMatchCard(match, 'clue', mockT, { detailPageUrl })

    expect(card.duplicateLabel).toBe('popup_duplicate_group_bookmark:3')
  })

  it('includeSiblings:false 时不挂 siblings', () => {
    const match: RecallMatch = {
      ...excerptMatch(),
      duplicateGroup: {
        totalCount: 2,
        siblings: [excerptMatch('other')]
      }
    }

    const card = toRecallMatchCard(match, 'clue', mockT, {
      detailPageUrl,
      includeSiblings: false
    })

    expect(card.duplicateTotalCount).toBe(2)
    expect(card.siblings).toBeUndefined()
  })

  it('totalCount<2 时不展示 duplicate 字段', () => {
    const card = toRecallMatchCard(bookmarkMatch(), 'clue', mockT, { detailPageUrl })

    expect(card.duplicateTotalCount).toBeUndefined()
    expect(card.duplicateLabel).toBeUndefined()
  })

  it('F10：行为合成卡展示最近访问，不含「保存于」/假刚保存', () => {
    const lastVisitMs = Date.parse('2026-07-01T12:00:00.000Z')
    const match: RecallMatch = {
      item: buildBehaviorDomainMemoryItem({
        ownerId: baseContext.ownerId,
        domain: 'github.com',
        url: 'https://github.com/',
        lastVisitTime: lastVisitMs,
        nowIso: '2026-11-25T12:00:00.000Z'
      }),
      score: 42,
      matchedFields: ['behavior_preference']
    }

    const card = toRecallMatchCard(match, '我最常看的网站', mockT, { detailPageUrl })

    expect(card.savedAtLabel).toMatch(/^recall_card_last_visited:/)
    expect(card.savedAtLabel).not.toContain('recall_card_saved')
    expect(card.savedAtLabel).not.toContain('刚保存')
    expect(card.savedAtLabel).not.toContain('Just saved')
    expect(card.savedAtIso).toBe('2026-07-01T12:00:00.000Z')
  })

  it('F10：行为合成卡无最近访问时隐藏时间行', () => {
    const match: RecallMatch = {
      item: buildBehaviorDomainMemoryItem({
        ownerId: baseContext.ownerId,
        domain: 'example.com',
        url: 'https://example.com/',
        nowIso: '2026-11-25T12:00:00.000Z'
      }),
      score: 1,
      matchedFields: ['behavior_preference']
    }

    const card = toRecallMatchCard(match, 'clue', mockT, { detailPageUrl })

    expect(card.savedAtLabel).toBeUndefined()
    expect(card.savedAtIso).toBeUndefined()
  })

  it('保存时间口径统一 resolveMemoryItemSavedAtIso（书签优先 chromeCreatedAt）', () => {
    const match: RecallMatch = {
      item: createBookmarkMemoryItem({
        ...baseContext,
        now: () => '2026-10-28T06:00:00.000Z',
        payload: {
          title: 'Chrome star bookmark',
          url: 'https://example.com/star',
          chromeCreatedAt: '2026-10-06T08:00:00.000Z'
        }
      }),
      score: 30,
      matchedFields: ['title']
    }

    const card = toRecallMatchCard(match, 'star', mockT, {
      detailPageUrl,
      nowMs: Date.parse('2026-10-28T12:00:00.000Z')
    })

    expect(card.savedAtIso).toBe('2026-10-06T08:00:00.000Z')
  })

  it('透传对上行与差异行，且 outcomePair 单独存在时不渲染 reasonLine/matchLines', () => {
    const match: RecallMatch = {
      item: createBookmarkMemoryItem({
        ...baseContext,
        now: () => '2026-10-06T08:00:00.000Z',
        payload: {
          title: 'SQLite docs',
          url: 'https://sqlite.org/docs',
          chromeCreatedAt: '2026-10-06T08:00:00.000Z'
        }
      }),
      score: 25,
      matchedFields: ['title', 'outcomePair'],
      evidence: {
        fieldHits: { title: [{ term: 'sqlite', kind: 'exact' }] },
        time: {
          targetLabel: 'last_week',
          targetFrom: '2026-10-21T00:00:00.000Z',
          targetTo: '2026-10-27T23:59:59.999Z',
          inRange: false,
          savedAtIso: '2026-10-06T08:00:00.000Z',
          nowMs: Date.parse('2026-10-28T12:00:00.000Z'),
          relaxed: true
        }
      }
    }

    const card = toRecallMatchCard(match, 'sqlite', mockT, {
      detailPageUrl,
      nowMs: Date.parse('2026-10-28T12:00:00.000Z')
    })
    expect(card.matchLines).toHaveLength(1)
    expect(card.diffLines).toHaveLength(1)
    expect(card.reasonLine).not.toContain('outcomePair')

    const outcomeOnly: RecallMatch = {
      item: match.item,
      score: 12,
      matchedFields: ['outcomePair']
    }
    const emptyCard = toRecallMatchCard(outcomeOnly, 'sqlite', mockT, { detailPageUrl })
    expect(emptyCard.matchLines).toBeUndefined()
    expect(emptyCard.diffLines).toBeUndefined()
    expect(emptyCard.reasonLine).toBeUndefined()
  })
})
