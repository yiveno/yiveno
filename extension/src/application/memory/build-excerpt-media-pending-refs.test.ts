import { describe, expect, it } from 'vitest'

import { buildExcerptMediaPendingRefs } from '@/application/memory/build-excerpt-media-pending-refs'
import { MEMORY_MEDIA_MAX_IMAGES_PER_EXCERPT } from '@/infrastructure/indexeddb/memory-media-types'

const OWNER = '11111111-1111-4111-8111-111111111111'
const ITEM = '22222222-2222-4222-8222-222222222222'

describe('buildExcerptMediaPendingRefs', () => {
  it('https → pending；http → blocked_unsafe/http_not_auto_fetched；其它 → blocked', async () => {
    const text = [
      '![a](https://cdn.example.com/a.png)',
      '![b](http://cdn.example.com/b.png)',
      '![c](data:image/png;base64,xx)'
    ].join('\n')
    const refs = await buildExcerptMediaPendingRefs({
      ownerId: OWNER,
      memoryItemId: ITEM,
      selectedText: text,
      nowIso: '2026-12-14T00:00:00.000Z'
    })
    expect(refs).toHaveLength(3)
    const https = refs.find(r => r.sourceUrl.startsWith('https://'))
    const http = refs.find(r => r.sourceUrl.startsWith('http://'))
    const other = refs.find(r => r.sourceUrl.startsWith('data:'))
    expect(https?.status).toBe('pending')
    expect(https?.failureCode).toBeNull()
    expect(https?.refKey.startsWith('md')).toBe(true)
    expect(https?.refKey.length).toBe(18)
    expect(http?.status).toBe('blocked_unsafe')
    expect(http?.failureCode).toBe('http_not_auto_fetched')
    expect(other?.status).toBe('blocked_unsafe')
    expect(other?.failureCode).toBe('unsupported_protocol')
  })

  it('独立成段链接图入队；svg 不入队', async () => {
    const text = [
      '[shot](https://cdn.example.com/a.png)',
      '',
      '[icon](https://cdn.example.com/a.svg)',
      '',
      '[Chart](https://images.openai.com/static-rsc/x?purpose=inline)'
    ].join('\n')
    const refs = await buildExcerptMediaPendingRefs({
      ownerId: OWNER,
      memoryItemId: ITEM,
      selectedText: text,
      nowIso: '2026-12-14T00:00:00.000Z'
    })
    expect(refs).toHaveLength(2)
    expect(refs.every(r => r.status === 'pending')).toBe(true)
    expect(refs.some(r => r.sourceUrl.includes('a.svg'))).toBe(false)
  })

  it('超过上限写 failed/too_many_images', async () => {
    const lines: string[] = []
    for (let i = 0; i < MEMORY_MEDIA_MAX_IMAGES_PER_EXCERPT + 2; i += 1) {
      lines.push(`![x](https://cdn.example.com/img-${i}.png)`)
    }
    const refs = await buildExcerptMediaPendingRefs({
      ownerId: OWNER,
      memoryItemId: ITEM,
      selectedText: lines.join('\n')
    })
    expect(refs).toHaveLength(MEMORY_MEDIA_MAX_IMAGES_PER_EXCERPT + 2)
    const overflow = refs.filter(r => r.failureCode === 'too_many_images')
    expect(overflow).toHaveLength(2)
    expect(overflow.every(r => r.status === 'failed')).toBe(true)
  })
})
