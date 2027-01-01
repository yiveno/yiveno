import { describe, expect, test } from 'bun:test'

import { MemoryItemSchema } from '../schemas/memory-item'

const baseItem = {
  id: '11111111-1111-4111-8111-111111111111',
  ownerId: '22222222-2222-4222-8222-222222222222',
  sourceLocalProfileId: '33333333-3333-4333-8333-333333333333',
  type: 'bookmark' as const,
  payload: {
    title: 'Example',
    url: 'https://example.com/',
    domain: 'example.com'
  },
  clues: {
    keywords: [],
    entities: [],
    tags: [],
    openCount: 0,
    dismissCount: 0
  },
  createdAt: '2026-08-03T00:00:00.000Z',
  updatedAt: '2026-08-03T00:00:00.000Z'
}

const excerptBase = {
  id: '55555555-5555-4555-8555-555555555555',
  ownerId: '22222222-2222-4222-8222-222222222222',
  sourceLocalProfileId: '33333333-3333-4333-8333-333333333333',
  type: 'text_excerpt' as const,
  clues: {
    keywords: [],
    entities: [],
    tags: [],
    openCount: 0,
    dismissCount: 0,
    captureEntry: 'manual' as const
  },
  createdAt: '2026-08-03T00:00:00.000Z',
  updatedAt: '2026-08-03T00:00:00.000Z'
}

describe('MemoryItemSchema（云同步入站）', () => {
  test('合法 bookmark 可通过', () => {
    const parsed = MemoryItemSchema.safeParse(baseItem)
    expect(parsed.success).toBe(true)
  })

  test('跨用户伪造可由调用方比对 ownerId', () => {
    const parsed = MemoryItemSchema.parse(baseItem)
    const tokenUserId = '44444444-4444-4444-8444-444444444444'
    expect(parsed.ownerId === tokenUserId).toBe(false)
  })

  test('旧网页摘录（带 sourceUrl/domain）仍可解析', () => {
    const parsed = MemoryItemSchema.safeParse({
      ...excerptBase,
      payload: {
        selectedText: 'legacy web excerpt',
        sourceUrl: 'https://example.com/a',
        pageTitle: 'Example',
        domain: 'example.com'
      },
      clues: { ...excerptBase.clues, captureEntry: 'selection_toolbar' }
    })
    expect(parsed.success).toBe(true)
  })

  test('手动无来源摘录可通过（含 captureEntry=manual）', () => {
    const parsed = MemoryItemSchema.safeParse({
      ...excerptBase,
      payload: {
        selectedText: 'typed by hand',
        pageTitle: ''
      }
    })
    expect(parsed.success).toBe(true)
  })

  test('手动 sourceLabel 摘录可通过', () => {
    const parsed = MemoryItemSchema.safeParse({
      ...excerptBase,
      payload: {
        selectedText: 'typed by hand',
        pageTitle: '',
        sourceLabel: 'meeting notes',
        origin: 'user'
      }
    })
    expect(parsed.success).toBe(true)
  })

  test('带原位锚点 anchor 的网页摘录可通过并完整保留', () => {
    const anchor = {
      normVersion: 1,
      quote: {
        exact: 'in-situ anchor',
        prefix: 'before ',
        suffix: ' after'
      },
      position: {
        start: 7,
        end: 21
      },
      xpath: {
        startContainer: '/html/body/p[1]/text()[1]',
        startOffset: 7,
        endContainer: '/html/body/p[1]/text()[1]',
        endOffset: 21
      }
    }
    const parsed = MemoryItemSchema.safeParse({
      ...excerptBase,
      payload: {
        selectedText: 'in-situ anchor',
        sourceUrl: 'https://example.com/a',
        pageTitle: 'Example',
        domain: 'example.com',
        anchor
      },
      clues: { ...excerptBase.clues, captureEntry: 'selection_toolbar' }
    })
    expect(parsed.success).toBe(true)
    if (parsed.success && parsed.data.type === 'text_excerpt') {
      expect(parsed.data.payload.anchor).toEqual(anchor)
    }
  })

  test('anchor 违反 64 字符封顶或偏移非法时拒绝', () => {
    const overCap = MemoryItemSchema.safeParse({
      ...excerptBase,
      payload: {
        selectedText: 'x',
        pageTitle: '',
        anchor: {
          normVersion: 1,
          quote: {
            exact: 'x',
            prefix: 'p'.repeat(65),
            suffix: ''
          },
          position: { start: 0, end: 1 },
          xpath: {
            startContainer: '/html/body/p[1]/text()[1]',
            startOffset: 0,
            endContainer: '/html/body/p[1]/text()[1]',
            endOffset: 1
          }
        }
      }
    })
    expect(overCap.success).toBe(false)

    const badPos = MemoryItemSchema.safeParse({
      ...excerptBase,
      payload: {
        selectedText: 'x',
        pageTitle: '',
        anchor: {
          normVersion: 1,
          quote: { exact: 'x', prefix: '', suffix: '' },
          position: { start: 10, end: 5 },
          xpath: {
            startContainer: '/html/body/p[1]/text()[1]',
            startOffset: 0,
            endContainer: '/html/body/p[1]/text()[1]',
            endOffset: 1
          }
        }
      }
    })
    expect(badPos.success).toBe(false)
  })
})
