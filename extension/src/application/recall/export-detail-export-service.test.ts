import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { beforeEach, describe, expect, it, vi } from 'vitest'

import { formatLocalCalendarDay } from '@/core/common/format-local-calendar-day'
import { readZipStore } from '@/core/common/zip-store'
import type { MemoryItem } from '@/core/memory/memory-item'
import {
  DETAIL_EXPORT_CLIPBOARD_IMAGE_OMITTED_SUFFIX,
  DETAIL_EXPORT_IMAGE_NOT_SAVED_NOTE
} from '@/core/recall/detail-export-media'

const OWNER = '11111111-1111-4111-8111-111111111111'
const ITEM = '22222222-2222-4222-8222-222222222222'
const SHA = 'abcdef0123456789' + '0'.repeat(48)
const NOW = '2026-12-14T12:00:00.000Z'
const SIGNED = 'https://cdn.example.com/a.png?Signature=dead&w=1'
const REMOTE = 'https://cdn.example.com/missing.png?token=zzz'

const listRefsByItem = vi.fn()
const getBlob = vi.fn()
const getById = vi.fn()

vi.mock('@/infrastructure/indexeddb/memory-media-repository', () => ({
  memoryMediaRepository: {
    listRefsByItem: (...args: unknown[]) => listRefsByItem(...args),
    getBlob: (...args: unknown[]) => getBlob(...args)
  }
}))

vi.mock('@/application/memory/memory-item-service', () => ({
  memoryItemService: {
    getById: (...args: unknown[]) => getById(...args)
  }
}))

vi.mock('@/infrastructure/logging/flow-log', () => ({
  flowStart: () => 0,
  flowOk: () => undefined,
  flowFail: () => undefined
}))

vi.mock('@/infrastructure/logging/logger', () => ({
  logger: { info: () => undefined, warn: () => undefined, error: () => undefined }
}))

function makeExcerpt(selectedText: string): MemoryItem {
  return {
    id: ITEM,
    type: 'text_excerpt',
    createdAt: NOW,
    updatedAt: NOW,
    payload: {
      sourceUrl: 'https://example.com/page',
      selectedText,
      pageTitle: 'Diagram Notes',
      domain: 'example.com'
    },
    clues: {
      keywords: [],
      entities: [],
      tags: [],
      openCount: 0,
      settledCount: 0,
      dismissCount: 0
    },
    ownerId: OWNER,
    sourceLocalProfileId: OWNER
  }
}

describe('exportDetailExport · 媒体 zip', () => {
  beforeEach(() => {
    listRefsByItem.mockReset()
    getBlob.mockReset()
    getById.mockReset()
  })

  it('含 ready 本机图 → zip（export.md + assets）；正文相对路径；零签名参数', async () => {
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
    getById.mockResolvedValue(makeExcerpt(`Intro\n\n![chart](${SIGNED})\n\n![gone](${REMOTE})`))
    listRefsByItem.mockResolvedValue([
      {
        id: 'ref1',
        ownerId: OWNER,
        memoryItemId: ITEM,
        refKey: 'k1',
        sourceKind: 'markdown_image',
        sourceUrl: SIGNED,
        sourceUrlHash: 'h'.repeat(64),
        urlLooksSigned: true,
        alt: 'chart',
        status: 'ready',
        blobSha256: SHA,
        failureCode: null,
        firstFrameOnly: false,
        attemptCount: 1,
        lastAttemptAt: NOW,
        nextRetryAt: null,
        createdAt: NOW,
        updatedAt: NOW
      }
    ])
    getBlob.mockResolvedValue({
      id: `${OWNER}\0${SHA}`,
      ownerId: OWNER,
      sha256: SHA,
      mimeType: 'image/png',
      byteSize: png.byteLength,
      width: 1,
      height: 1,
      originalByteSize: png.byteLength,
      originalMimeType: 'image/png',
      encodedKind: 'png',
      isAnimated: false,
      hasAlpha: false,
      thumbByteSize: 0,
      thumbWidth: 0,
      thumbHeight: 0,
      thumbMimeType: null,
      createdAt: NOW,
      lastAccessedAt: NOW,
      bytes: png.buffer,
      thumbBytes: null
    })

    const { exportDetailExport } = await import('@/application/recall/export-detail-export-service')
    const result = await exportDetailExport([ITEM])

    expect(result.zipBase64).toBeTruthy()
    expect(result.imageCount).toBe(1)
    expect(result.missingImageCount).toBe(1)
    expect(result.downloadFileName).toMatch(/\.zip$/)
    expect(result.markdown).toContain('![chart](assets/abcdef0123456789.png)')
    expect(result.markdown).toContain(DETAIL_EXPORT_IMAGE_NOT_SAVED_NOTE)
    expect(result.markdown).not.toMatch(/Signature=|token=/i)
    expect(result.pack.items[0]).toMatchObject({ type: 'text_excerpt' })
    if (result.pack.items[0]?.type === 'text_excerpt') {
      expect(result.pack.items[0].selectedText).not.toMatch(/Signature=|token=/i)
    }

    const zipBytes = Uint8Array.from(atob(result.zipBase64!), c => c.charCodeAt(0))
    const entries = readZipStore(zipBytes)
    expect(entries.map(e => e.path).sort()).toEqual(
      ['assets/abcdef0123456789.png', 'export.md'].sort()
    )
    const md = new TextDecoder().decode(entries.find(e => e.path === 'export.md')!.bytes)
    expect(md).toContain('assets/abcdef0123456789.png')
    const asset = entries.find(e => e.path === 'assets/abcdef0123456789.png')!
    expect(Array.from(asset.bytes)).toEqual(Array.from(png))

    expect(result.clipboardMarkdown).toContain(
      `chart${DETAIL_EXPORT_CLIPBOARD_IMAGE_OMITTED_SUFFIX}`
    )
    expect(result.clipboardMarkdown).not.toContain('https://cdn.example.com')
  })

  it('无 ready 图 → 单 md；blob 损坏单图缺失不整单失败', async () => {
    getById.mockResolvedValue(makeExcerpt('Hello only text'))
    listRefsByItem.mockResolvedValue([])
    const { exportDetailExport } = await import('@/application/recall/export-detail-export-service')
    const plain = await exportDetailExport([ITEM])
    expect(plain.zipBase64).toBeUndefined()
    expect(plain.downloadFileName).toMatch(/\.md$/)
    expect(plain.markdown).toContain('Hello only text')
    expect(plain.imageCount).toBe(0)

    // blob 字节不符 → 缺失明示，仍成功
    getById.mockResolvedValue(makeExcerpt(`![x](${SIGNED})`))
    listRefsByItem.mockResolvedValue([
      {
        id: 'ref1',
        ownerId: OWNER,
        memoryItemId: ITEM,
        refKey: 'k1',
        sourceKind: 'markdown_image',
        sourceUrl: SIGNED,
        sourceUrlHash: 'h'.repeat(64),
        urlLooksSigned: true,
        alt: 'x',
        status: 'ready',
        blobSha256: SHA,
        failureCode: null,
        firstFrameOnly: false,
        attemptCount: 1,
        lastAttemptAt: NOW,
        nextRetryAt: null,
        createdAt: NOW,
        updatedAt: NOW
      }
    ])
    getBlob.mockResolvedValue({
      id: `${OWNER}\0${SHA}`,
      ownerId: OWNER,
      sha256: SHA,
      mimeType: 'image/png',
      byteSize: 99,
      width: 1,
      height: 1,
      originalByteSize: 99,
      originalMimeType: 'image/png',
      encodedKind: 'png',
      isAnimated: false,
      hasAlpha: false,
      thumbByteSize: 0,
      thumbWidth: 0,
      thumbHeight: 0,
      thumbMimeType: null,
      createdAt: NOW,
      lastAccessedAt: NOW,
      bytes: new Uint8Array([1, 2, 3]).buffer,
      thumbBytes: null
    })
    const broken = await exportDetailExport([ITEM])
    expect(broken.zipBase64).toBeUndefined()
    expect(broken.missingImageCount).toBe(1)
    expect(broken.markdown).toContain(DETAIL_EXPORT_IMAGE_NOT_SAVED_NOTE)
    expect(broken.markdown).not.toMatch(/Signature=/i)
  })

  it('下载文件名日期=本地日历日（与面单同一 formatLocalCalendarDay）', () => {
    const src = readFileSync(
      join(dirname(fileURLToPath(import.meta.url)), 'export-detail-export-service.ts'),
      'utf8'
    )
    expect(src).toContain('formatLocalCalendarDay(new Date())')
    expect(src).not.toMatch(/toISOString\(\)\.slice\(0,\s*10\)/)
    const now = new Date(2026, 11, 28, 22, 30, 0)
    expect(formatLocalCalendarDay(now)).toBe('2026-12-28')
  })
})
