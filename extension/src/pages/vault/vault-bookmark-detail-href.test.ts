import { beforeEach, describe, expect, it, vi } from 'vitest'

import {
  createBookmarkMemoryItem,
  createTextExcerptMemoryItem
} from '@/core/memory/create-memory-item'
import { getMemoryItemOpenHref } from '@/core/recall/memory-open-href'
import { VAULT_SYNTHETIC_BOOKMARK_OWNER_ID } from '@/core/memory/vault-asset-union'
import {
  buildVaultBookmarkDetailHref,
  resolveVaultBookmarkCardActivate,
  resolveVaultExcerptListRowHref
} from '@/pages/vault/vault-bookmark-detail-href'

const baseContext = {
  ownerId: '11111111-1111-4111-8111-111111111111',
  sourceLocalProfileId: '22222222-2222-4222-8222-222222222222',
  now: () => '2026-07-22T06:00:00.000Z'
}

const detailPageUrl = 'chrome-extension://abcdefghijklmnopqrstuvwxyzabcdef/detail.html'

describe('vault-bookmark-detail-href', () => {
  beforeEach(() => {
    vi.stubGlobal('chrome', {
      runtime: {
        getURL: (path: string) => `chrome-extension://test/${path}`
      }
    })
  })

  it('入库书签详情 href 带 id 与 type=bookmark', () => {
    const href = buildVaultBookmarkDetailHref(detailPageUrl, 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa')
    expect(href).toContain('/detail.html?')
    expect(href).toContain('id=aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa')
    expect(href).toContain('type=bookmark')
  })

  it('平铺行：入库书签 → 详情；合成书签 / 摘录沿用 getMemoryItemOpenHref', () => {
    const stored = createBookmarkMemoryItem({
      ...baseContext,
      payload: { title: 'Stored', url: 'https://example.com/stored' }
    })
    const synthetic = createBookmarkMemoryItem({
      ...baseContext,
      ownerId: VAULT_SYNTHETIC_BOOKMARK_OWNER_ID,
      payload: { title: 'Chrome only', url: 'https://example.com/chrome-only' }
    })
    const excerpt = createTextExcerptMemoryItem({
      ...baseContext,
      payload: {
        selectedText: 'hello',
        sourceUrl: 'https://example.com/ex',
        pageTitle: 'Ex'
      }
    })

    const storedHref = resolveVaultExcerptListRowHref(stored, detailPageUrl)
    expect(storedHref).toContain('type=bookmark')
    expect(storedHref).toContain(stored.id)
    expect(storedHref).not.toBe(stored.payload.url)

    expect(resolveVaultExcerptListRowHref(synthetic, detailPageUrl)).toBe(
      getMemoryItemOpenHref(synthetic, { detailPageUrl })
    )
    expect(resolveVaultExcerptListRowHref(excerpt, detailPageUrl)).toBe(
      getMemoryItemOpenHref(excerpt, { detailPageUrl })
    )
  })

  it('卡主激活：有 memoryItemId → detail；无则 source', () => {
    expect(
      resolveVaultBookmarkCardActivate({
        memoryItemId: 'm1',
        url: 'https://example.com/a'
      })
    ).toEqual({ kind: 'detail', memoryItemId: 'm1' })
    expect(
      resolveVaultBookmarkCardActivate({
        url: 'https://example.com/a'
      })
    ).toEqual({ kind: 'source', url: 'https://example.com/a' })
  })

  it('守卫：getMemoryItemOpenHref 书签仍返回原 URL（Omnibox / 直开语义）', () => {
    const item = createBookmarkMemoryItem({
      ...baseContext,
      payload: { title: 'Retention', url: 'https://example.com/retention' }
    })
    expect(getMemoryItemOpenHref(item, { detailPageUrl })).toBe('https://example.com/retention')
  })
})
