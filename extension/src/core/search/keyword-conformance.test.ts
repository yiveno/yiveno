import { describe, expect, it } from 'vitest'

import {
  createBookmarkMemoryItem,
  createTextExcerptMemoryItem
} from '@/core/memory/create-memory-item'
import {
  normalizeKeywordHost,
  normalizeKeywordText,
  rankMemoryItemsByKeywordConformance,
  selectMemoryItemsByKeywordConformance,
  tokenizeKeywordQuery
} from '@/core/search/keyword-conformance'

const baseContext = {
  ownerId: '11111111-1111-4111-8111-111111111111',
  sourceLocalProfileId: '22222222-2222-4222-8222-222222222222',
  now: () => '2026-07-22T06:00:00.000Z'
}

describe('keyword-conformance normalize / tokenize', () => {
  it('Unicode 小写 + 空白折叠', () => {
    expect(normalizeKeywordText('  Foo   BAR\n')).toBe('foo bar')
  })

  it('host 去 www 前缀', () => {
    expect(normalizeKeywordHost('WWW.Example.COM')).toBe('example.com')
  })

  it('分词丢弃 ASCII 单字母/单数字，保留非 ASCII 单字', () => {
    expect(tokenizeKeywordQuery('a B 3 长 retention')).toEqual(['长', 'retention'])
  })

  it('无空格连续段经标点切分后各段仍为词项', () => {
    expect(tokenizeKeywordQuery('github.com/cqw')).toEqual(['github', 'com', 'cqw'])
    expect(tokenizeKeywordQuery('i18n:check')).toEqual(['i18n', 'check'])
  })
})

describe('rankMemoryItemsByKeywordConformance', () => {
  it('多词查询单项命中不入选；全部词项命中才入选', () => {
    const onlyRetention = createBookmarkMemoryItem({
      ...baseContext,
      payload: {
        title: 'Retention playbook',
        url: 'https://docs.example.com/retention'
      }
    })
    const both = createBookmarkMemoryItem({
      ...baseContext,
      payload: {
        title: 'Retention analysis notes',
        url: 'https://docs.example.com/analysis'
      }
    })
    const ranked = rankMemoryItemsByKeywordConformance(
      [onlyRetention, both],
      'retention analysis',
      { profile: 'vault' }
    )
    expect(ranked.map(m => m.item.id)).toEqual([both.id])
  })

  it('短语连贯命中排序靠前', () => {
    const phraseHit = createBookmarkMemoryItem({
      ...baseContext,
      payload: {
        title: 'retention analysis guide',
        url: 'https://example.com/phrase'
      },
      now: () => '2026-01-01T00:00:00.000Z'
    })
    const termsOnly = createBookmarkMemoryItem({
      ...baseContext,
      payload: {
        title: 'analysis of retention elsewhere',
        url: 'https://example.com/terms'
      },
      now: () => '2026-12-01T00:00:00.000Z'
    })
    const ranked = rankMemoryItemsByKeywordConformance(
      [termsOnly, phraseHit],
      'retention analysis',
      { profile: 'vault' }
    )
    expect(ranked[0]?.item.id).toBe(phraseHit.id)
    expect(ranked[0]?.phraseHit).toBe(true)
    expect(ranked[1]?.phraseHit).toBe(false)
  })

  it('host 词项可命中域名/URL', () => {
    const excerpt = createTextExcerptMemoryItem({
      ...baseContext,
      payload: {
        selectedText: 'review notes',
        sourceUrl: 'https://www.rottentomatoes.com/m/oppenheimer',
        pageTitle: 'Oppenheimer'
      }
    })
    const noise = createBookmarkMemoryItem({
      ...baseContext,
      payload: {
        title: 'Unrelated',
        url: 'https://example.com/x'
      }
    })
    const ranked = rankMemoryItemsByKeywordConformance([noise, excerpt], 'rottentomatoes.com', {
      profile: 'vault'
    })
    expect(ranked.map(m => m.item.id)).toEqual([excerpt.id])
  })

  it('CJK 单字与连续段命中', () => {
    const continuous = createBookmarkMemoryItem({
      ...baseContext,
      payload: {
        title: '长春旅游攻略',
        url: 'https://example.com/cjk1'
      }
    })
    const single = createTextExcerptMemoryItem({
      ...baseContext,
      payload: {
        selectedText: '关于龙的笔记',
        sourceUrl: 'https://example.com/cjk2',
        pageTitle: '笔记'
      }
    })
    expect(
      rankMemoryItemsByKeywordConformance([continuous, single], '长春旅游', {
        profile: 'vault'
      }).map(m => m.item.id)
    ).toEqual([continuous.id])
    expect(
      rankMemoryItemsByKeywordConformance([continuous, single], '龙', {
        profile: 'vault'
      }).map(m => m.item.id)
    ).toEqual([single.id])
  })

  it('词形变体不入选（须字面子串）', () => {
    const singular = createBookmarkMemoryItem({
      ...baseContext,
      payload: {
        title: 'client guide',
        url: 'https://example.com/client'
      }
    })
    const ranked = rankMemoryItemsByKeywordConformance([singular], 'clients', {
      profile: 'vault'
    })
    expect(ranked).toHaveLength(0)
  })

  it('两档入选集完全一致；Omnibox 可用行为信号重排', () => {
    const cold = createBookmarkMemoryItem({
      ...baseContext,
      payload: {
        title: 'retention cold',
        url: 'https://example.com/cold'
      },
      now: () => '2026-06-01T00:00:00.000Z'
    })
    const hot = createBookmarkMemoryItem({
      ...baseContext,
      payload: {
        title: 'retention hot',
        url: 'https://example.com/hot'
      },
      clues: {
        openCount: 20,
        settledCount: 8,
        lastOpenedAt: '2026-07-20T00:00:00.000Z'
      },
      now: () => '2026-01-01T00:00:00.000Z'
    })

    const vaultIds = selectMemoryItemsByKeywordConformance([cold, hot], 'retention').map(
      item => item.id
    )
    const omnibox = rankMemoryItemsByKeywordConformance([cold, hot], 'retention', {
      profile: 'omnibox',
      nowMs: Date.parse('2026-07-22T00:00:00.000Z')
    })
    expect(omnibox.map(m => m.item.id).sort()).toEqual([...vaultIds].sort())
    expect(omnibox[0]?.item.id).toBe(hot.id)
  })
})
