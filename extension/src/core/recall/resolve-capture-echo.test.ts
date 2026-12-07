import { describe, expect, it } from 'vitest'

import {
  createBookmarkMemoryItem,
  createTextExcerptMemoryItem
} from '@/core/memory/create-memory-item'
import type { MemoryItem } from '@/core/memory/memory-item'
import {
  CAPTURE_ECHO_RECENT_EXCLUDE_MS,
  resolveCaptureEcho
} from '@/core/recall/resolve-capture-echo'

const OWNER = '11111111-1111-4111-8111-111111111111'
const PROFILE = '22222222-2222-4222-8222-222222222222'
const NOW_MS = Date.parse('2026-12-07T12:00:00.000Z')

function daysAgoIso(days: number): string {
  return new Date(NOW_MS - days * 24 * 60 * 60 * 1000).toISOString()
}

function excerpt(input: { text: string; note?: string; daysAgo: number; id?: string }): MemoryItem {
  const item = createTextExcerptMemoryItem({
    ownerId: OWNER,
    sourceLocalProfileId: PROFILE,
    now: () => daysAgoIso(input.daysAgo),
    payload: {
      selectedText: input.text,
      sourceUrl: 'https://example.com/a',
      pageTitle: 'Example page',
      domain: 'example.com'
    },
    ...(input.note ? { clues: { note: input.note } } : {})
  })
  if (input.id) {
    item.id = input.id
  }
  return item
}

function bookmark(input: {
  title: string
  url?: string
  note?: string
  daysAgo: number
}): MemoryItem {
  return createBookmarkMemoryItem({
    ownerId: OWNER,
    sourceLocalProfileId: PROFILE,
    now: () => daysAgoIso(input.daysAgo),
    payload: {
      title: input.title,
      url: input.url ?? 'https://docs.example.com/quota',
      chromeCreatedAt: daysAgoIso(input.daysAgo)
    },
    ...(input.note ? { clues: { note: input.note } } : {})
  })
}

describe('resolveCaptureEcho', () => {
  it('附注优先于无附注摘录与静默书签', () => {
    const noted = excerpt({
      text: 'Cloudflare Workers quota limits and retries',
      note: 'watch the Workers quota pit',
      daysAgo: 60
    })
    const plain = excerpt({
      text: 'Cloudflare Workers quota limits elsewhere',
      daysAgo: 90
    })
    const silent = bookmark({
      title: 'Cloudflare Workers quota docs',
      daysAgo: 120
    })
    const hit = resolveCaptureEcho({
      selectedText: 'Cloudflare Workers quota limit checklist',
      candidates: [silent, plain, noted],
      nowMs: NOW_MS
    })
    expect(hit?.item.id).toBe(noted.id)
    expect(hit?.tier).toBe(0)
  })

  it('排除 7 天内保存的候选', () => {
    const recent = excerpt({
      text: 'hydration mismatch React server components',
      note: 'SSR hydration note',
      daysAgo: 3
    })
    const old = excerpt({
      text: 'hydration mismatch React server components guide',
      note: 'old hydration note',
      daysAgo: 40
    })
    const hit = resolveCaptureEcho({
      selectedText: 'hydration mismatch React server components',
      candidates: [recent, old],
      nowMs: NOW_MS
    })
    expect(hit?.item.id).toBe(old.id)
    expect(NOW_MS - Date.parse(recent.createdAt)).toBeLessThan(CAPTURE_ECHO_RECENT_EXCLUDE_MS)
  })

  it('排除刚存自身（同 id）与同选区正文去重键', () => {
    const justSavedId = '33333333-3333-4333-8333-333333333333'
    const selfById = excerpt({
      text: 'vector embedding cosine similarity recall',
      daysAgo: 80,
      id: justSavedId
    })
    const selfByText = excerpt({
      text: 'vector embedding cosine similarity recall',
      daysAgo: 100
    })
    const other = excerpt({
      text: 'vector embedding cosine similarity notes',
      note: 'embedding tip',
      daysAgo: 90
    })
    const hit = resolveCaptureEcho({
      selectedText: 'vector embedding cosine similarity recall',
      candidates: [selfById, selfByText, other],
      excludeItemId: justSavedId,
      nowMs: NOW_MS
    })
    expect(hit?.item.id).toBe(other.id)
  })

  it('无命中返回 null', () => {
    const unrelated = excerpt({
      text: 'gardening tomato watering schedule',
      daysAgo: 50
    })
    expect(
      resolveCaptureEcho({
        selectedText: 'Cloudflare Workers quota limit checklist',
        candidates: [unrelated],
        nowMs: NOW_MS
      })
    ).toBeNull()
  })

  it('单通用短词不命中（英文）', () => {
    const item = excerpt({
      text: 'poem about the moon',
      note: 'poem',
      daysAgo: 40
    })
    expect(
      resolveCaptureEcho({
        selectedText: 'poem',
        candidates: [item],
        nowMs: NOW_MS
      })
    ).toBeNull()
  })

  it('单通用短词不命中（中文同类变体）', () => {
    const item = excerpt({
      text: '诗歌赏析入门',
      note: '诗',
      daysAgo: 40
    })
    expect(
      resolveCaptureEcho({
        selectedText: '诗',
        candidates: [item],
        nowMs: NOW_MS
      })
    ).toBeNull()
  })

  it('英文：≥2 可用词面命中摘录', () => {
    const item = excerpt({
      text: 'IndexedDB transaction abort retry backoff',
      daysAgo: 45
    })
    const hit = resolveCaptureEcho({
      selectedText: 'IndexedDB transaction abort handling',
      candidates: [item],
      nowMs: NOW_MS
    })
    expect(hit?.item.id).toBe(item.id)
    expect(hit?.tier).toBe(1)
    expect(hit?.matchedTermCount).toBeGreaterThanOrEqual(2)
  })

  it('中文同类变体：多词面命中摘录', () => {
    const item = excerpt({
      text: 'Cloudflare 配额 Workers 限流说明',
      daysAgo: 55
    })
    const hit = resolveCaptureEcho({
      selectedText: 'Cloudflare 配额 Workers 限流',
      candidates: [item],
      nowMs: NOW_MS
    })
    expect(hit?.item.id).toBe(item.id)
    expect(hit?.tier).toBe(1)
  })

  it('附注全文命中可过门（即使词面不足 2）', () => {
    const item = excerpt({
      text: 'short body',
      note: 'hydration mismatch React server components checklist',
      daysAgo: 70
    })
    const hit = resolveCaptureEcho({
      selectedText: 'hydration mismatch React server components checklist',
      candidates: [item],
      nowMs: NOW_MS
    })
    expect(hit?.item.id).toBe(item.id)
    expect(hit?.noteFullMatch).toBe(true)
    expect(hit?.tier).toBe(0)
  })

  it('静默书签仅在无附注/摘录候选且强匹配（≥3 词）时出', () => {
    const silent = bookmark({
      title: 'Cloudflare Workers quota limits docs',
      daysAgo: 100
    })
    const alone = resolveCaptureEcho({
      selectedText: 'Cloudflare Workers quota limits',
      candidates: [silent],
      nowMs: NOW_MS
    })
    expect(alone?.item.id).toBe(silent.id)
    expect(alone?.tier).toBe(2)

    const withExcerpt = excerpt({
      text: 'Cloudflare Workers quota limits guide',
      daysAgo: 80
    })
    const preferred = resolveCaptureEcho({
      selectedText: 'Cloudflare Workers quota limits',
      candidates: [silent, withExcerpt],
      nowMs: NOW_MS
    })
    expect(preferred?.item.id).toBe(withExcerpt.id)
    expect(preferred?.tier).toBe(1)
  })

  it('静默书签仅 2 词面不过强匹配门', () => {
    const silent = bookmark({
      title: 'Workers quota',
      url: 'https://docs.example.com/workers-quota',
      daysAgo: 100
    })
    expect(
      resolveCaptureEcho({
        selectedText: 'Workers quota overview',
        candidates: [silent],
        nowMs: NOW_MS
      })
    ).toBeNull()
  })
})
