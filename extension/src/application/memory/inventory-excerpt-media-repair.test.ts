import { describe, expect, it } from 'vitest'

import {
  inventoryExcerptMediaRepairNeeds,
  isExcerptMediaRefRepairableGap,
  listRepairableHttpsImagesForExcerpt
} from '@/application/memory/inventory-excerpt-media-repair'
import { buildExcerptMediaPendingRefs } from '@/application/memory/build-excerpt-media-pending-refs'
import {
  MEMORY_MEDIA_MAX_IMAGES_PER_EXCERPT,
  buildMemoryMediaRefId,
  type MemoryMediaRefRecord
} from '@/infrastructure/indexeddb/memory-media-types'

const OWNER = '11111111-1111-4111-8111-111111111111'
const ITEM = '22222222-2222-4222-8222-222222222222'
const NOW = '2026-12-14T12:00:00.000Z'

function readyRef(refKey: string, sourceUrl: string): MemoryMediaRefRecord {
  return {
    id: buildMemoryMediaRefId(OWNER, ITEM, refKey),
    ownerId: OWNER,
    memoryItemId: ITEM,
    refKey,
    sourceKind: 'markdown_image',
    sourceUrl,
    sourceUrlHash: 'a'.repeat(64),
    urlLooksSigned: false,
    alt: '',
    status: 'ready',
    blobSha256: 'b'.repeat(64),
    failureCode: null,
    firstFrameOnly: false,
    attemptCount: 1,
    lastAttemptAt: NOW,
    nextRetryAt: null,
    createdAt: NOW,
    updatedAt: NOW
  }
}

describe('inventory-excerpt-media-repair', () => {
  it('isExcerptMediaRefRepairableGap：ready/blocked/pending/fetching 不计；空/failed 计', () => {
    expect(isExcerptMediaRefRepairableGap(null)).toBe(true)
    expect(isExcerptMediaRefRepairableGap('pending')).toBe(false)
    expect(isExcerptMediaRefRepairableGap('fetching')).toBe(false)
    expect(isExcerptMediaRefRepairableGap('failed')).toBe(true)
    expect(isExcerptMediaRefRepairableGap('ready')).toBe(false)
    expect(isExcerptMediaRefRepairableGap('blocked_unsafe')).toBe(false)
  })

  it('ready 不计；http 不计；失败 ref 计入；无 ref 计入', async () => {
    const text = [
      '![ok](https://cdn.example.com/ready.png)',
      '![http](http://cdn.example.com/http.png)',
      '![miss](https://cdn.example.com/miss.png)',
      '![fail](https://cdn.example.com/fail.png)'
    ].join('\n')

    const built = await buildExcerptMediaPendingRefs({
      ownerId: OWNER,
      memoryItemId: ITEM,
      selectedText: text,
      nowIso: NOW
    })
    const readyBuilt = built.find(r => r.sourceUrl.includes('ready.png'))
    expect(readyBuilt).toBeTruthy()
    const failBuilt = built.find(r => r.sourceUrl.includes('fail.png'))
    expect(failBuilt).toBeTruthy()

    const refs: MemoryMediaRefRecord[] = [
      readyRef(readyBuilt!.refKey, readyBuilt!.sourceUrl),
      {
        ...failBuilt!,
        status: 'failed',
        failureCode: 'gone'
      }
    ]

    const needs = await listRepairableHttpsImagesForExcerpt({ selectedText: text, refs })
    const urls = needs.map(n => n.sourceUrl).sort()
    expect(urls).toEqual(['https://cdn.example.com/fail.png', 'https://cdn.example.com/miss.png'])
  })

  it('金样本链接图盘点计数大于零', async () => {
    const gold = [
      '[Chart of regional coverage](https://images.openai.com/static-rsc/img-aaa?purpose=inline&sig=1)',
      '',
      '[publinews.gt](https://publinews.gt/story/regional-coverage)',
      '',
      '[Second figure](https://images.openai.com/static-rsc/img-bbb?purpose=inline)',
      '',
      '[publinews.gt](https://publinews.gt/story/regional-coverage#fig2)'
    ].join('\n')
    const inventory = await inventoryExcerptMediaRepairNeeds([
      {
        memoryItemId: ITEM,
        selectedText: gold,
        refs: []
      }
    ])
    expect(inventory.excerptCount).toBe(1)
    expect(inventory.imageCount).toBeGreaterThan(0)
    expect(inventory.imageCount).toBe(2)
  })

  it('P2-05：修复路径与入队同口径 — 仅前 MEMORY_MEDIA_MAX_IMAGES_PER_EXCERPT 张', async () => {
    const lines: string[] = []
    for (let i = 0; i < MEMORY_MEDIA_MAX_IMAGES_PER_EXCERPT + 5; i += 1) {
      lines.push(`![n${i}](https://cdn.example.com/img-${i}.png)`)
    }
    const needs = await listRepairableHttpsImagesForExcerpt({
      selectedText: lines.join('\n'),
      refs: []
    })
    expect(needs).toHaveLength(MEMORY_MEDIA_MAX_IMAGES_PER_EXCERPT)
    expect(needs[0]?.sourceUrl).toBe('https://cdn.example.com/img-0.png')
    expect(needs[MEMORY_MEDIA_MAX_IMAGES_PER_EXCERPT - 1]?.sourceUrl).toBe(
      `https://cdn.example.com/img-${MEMORY_MEDIA_MAX_IMAGES_PER_EXCERPT - 1}.png`
    )
  })

  it('盘点计数：摘录数与图片数', async () => {
    const itemA = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
    const itemB = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
    const inventory = await inventoryExcerptMediaRepairNeeds([
      {
        memoryItemId: itemA,
        selectedText: '![a](https://cdn.example.com/a.png)\n![b](https://cdn.example.com/b.png)',
        refs: []
      },
      {
        memoryItemId: itemB,
        selectedText: '![c](http://cdn.example.com/c.png)',
        refs: []
      },
      {
        memoryItemId: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
        selectedText: 'plain text only',
        refs: []
      }
    ])
    expect(inventory.excerptCount).toBe(1)
    expect(inventory.imageCount).toBe(2)
    expect(inventory.items[0]?.memoryItemId).toBe(itemA)
  })
})
