import { beforeEach, describe, expect, it, vi } from 'vitest'

import {
  buildVaultHoverDetailFields,
  resolveBookmarkFolderPath,
  resolveChromeIdForVaultFolderPath,
  shouldShowVaultHoverUpdatedAt,
  truncateVaultHoverContent,
  VAULT_HOVER_EXCERPT_MAX_CHARS
} from '@/pages/vault/vault-item-hover-detail'

describe('truncateVaultHoverContent', () => {
  it('短文不截断', () => {
    expect(truncateVaultHoverContent('hello')).toEqual({ text: 'hello', truncated: false })
  })

  it('过长截断并标 truncated', () => {
    const long = 'a'.repeat(VAULT_HOVER_EXCERPT_MAX_CHARS + 40)
    const result = truncateVaultHoverContent(long)
    expect(result.truncated).toBe(true)
    expect(result.text.endsWith('…')).toBe(true)
    expect(result.text.length).toBeLessThanOrEqual(VAULT_HOVER_EXCERPT_MAX_CHARS + 1)
  })
})

describe('shouldShowVaultHoverUpdatedAt', () => {
  it('缺一则不显示', () => {
    expect(shouldShowVaultHoverUpdatedAt(null, '2026-01-02T00:00:00.000Z')).toBe(false)
    expect(shouldShowVaultHoverUpdatedAt('2026-01-01T00:00:00.000Z', null)).toBe(false)
  })

  it('相同不显示；不同显示', () => {
    const a = '2026-01-01T10:00:00.000Z'
    expect(shouldShowVaultHoverUpdatedAt(a, a)).toBe(false)
    expect(shouldShowVaultHoverUpdatedAt(a, '2026-01-02T10:00:00.000Z')).toBe(true)
  })
})

describe('resolveBookmarkFolderPath', () => {
  const unnamed = 'Unnamed folder'

  it('嵌套文件夹路径完整且顺序正确；跳过 Chrome 无标题顶层根', () => {
    const nodeById = new Map([
      ['0', { parentId: null, kind: 'folder' as const, title: unnamed }],
      ['bar', { parentId: '0', kind: 'folder' as const, title: 'Bookmarks Bar' }],
      ['study', { parentId: 'bar', kind: 'folder' as const, title: 'Study' }],
      ['deep', { parentId: 'study', kind: 'folder' as const, title: 'Papers' }],
      ['bm1', { parentId: 'deep', kind: 'bookmark' as const, title: 'Paper' }]
    ])
    expect(resolveBookmarkFolderPath(nodeById, 'bm1', unnamed)).toBe(
      'Bookmarks Bar / Study / Papers'
    )
  })

  it('根节点不出现在路径中；仅下一层真实文件夹', () => {
    const nodeById = new Map([
      ['0', { parentId: null, kind: 'folder' as const, title: '' }],
      ['bar', { parentId: '0', kind: 'folder' as const, title: '书签栏' }],
      ['bm', { parentId: 'bar', kind: 'bookmark' as const, title: 'X' }]
    ])
    expect(resolveBookmarkFolderPath(nodeById, 'bm', unnamed)).toBe('书签栏')
  })

  it('叶子直接挂在 Chrome 根下、无真实文件夹祖先 → null', () => {
    const nodeById = new Map([
      ['0', { parentId: null, kind: 'folder' as const, title: unnamed }],
      ['bm', { parentId: '0', kind: 'bookmark' as const, title: 'orphan' }]
    ])
    expect(resolveBookmarkFolderPath(nodeById, 'bm', unnamed)).toBeNull()
  })

  it('无名真实文件夹（非顶层根）仍用 unnamed 标签', () => {
    const nodeById = new Map([
      ['0', { parentId: null, kind: 'folder' as const, title: unnamed }],
      ['bar', { parentId: '0', kind: 'folder' as const, title: '书签栏' }],
      ['anon', { parentId: 'bar', kind: 'folder' as const, title: '' }],
      ['bm', { parentId: 'anon', kind: 'bookmark' as const, title: 'Y' }]
    ])
    expect(resolveBookmarkFolderPath(nodeById, 'bm', unnamed)).toBe(`书签栏 / ${unnamed}`)
  })

  it('非书签返回 null', () => {
    const nodeById = new Map([['folder', { parentId: null, kind: 'folder' as const, title: 'F' }]])
    expect(resolveBookmarkFolderPath(nodeById, 'folder', unnamed)).toBeNull()
  })
})

describe('resolveChromeIdForVaultFolderPath', () => {
  it('payload 有 chromeBookmarkId 且在索引中 → 直接用', () => {
    const nodeById = new Map([['c1', { kind: 'bookmark' as const, memoryItemId: 'm1' }]])
    expect(
      resolveChromeIdForVaultFolderPath(nodeById, {
        chromeBookmarkId: 'c1',
        memoryItemId: 'm1'
      })
    ).toBe('c1')
  })

  it('payload 无 chromeBookmarkId 但索引 memoryItemId 对齐 → 回退 chromeId', () => {
    const nodeById = new Map([
      ['bar', { kind: 'folder' as const }],
      ['c9', { kind: 'bookmark' as const, memoryItemId: 'mem-aligned' }]
    ])
    expect(
      resolveChromeIdForVaultFolderPath(nodeById, {
        chromeBookmarkId: null,
        memoryItemId: 'mem-aligned'
      })
    ).toBe('c9')
  })

  it('payload chromeBookmarkId 不在索引时仍可按 memoryItemId 对齐', () => {
    const nodeById = new Map([['real', { kind: 'bookmark' as const, memoryItemId: 'm-real' }]])
    expect(
      resolveChromeIdForVaultFolderPath(nodeById, {
        chromeBookmarkId: 'stale-id',
        memoryItemId: 'm-real'
      })
    ).toBe('real')
  })

  it('无对齐 → null（文件夹行隐藏）', () => {
    const nodeById = new Map([['c1', { kind: 'bookmark' as const, memoryItemId: 'other' }]])
    expect(
      resolveChromeIdForVaultFolderPath(nodeById, {
        chromeBookmarkId: null,
        memoryItemId: 'missing'
      })
    ).toBeNull()
  })
})

describe('buildVaultHoverDetailFields', () => {
  beforeEach(() => {
    vi.stubGlobal('chrome', {
      i18n: {
        getUILanguage: () => 'en-US',
        getMessage: (key: string) => key
      }
    })
  })

  it('摘录：空字段整行隐藏；时间带存入于标签；截断标记；含页面标题', () => {
    const long = 'x'.repeat(VAULT_HOVER_EXCERPT_MAX_CHARS + 10)
    const fields = buildVaultHoverDetailFields({
      kind: 'text_excerpt',
      excerpt: long,
      note: null,
      url: 'https://example.com/a',
      domain: 'example.com',
      sourceTitle: '  Example Page  ',
      savedAtIso: '2026-06-01T12:00:00.000Z',
      updatedAtIso: '2026-06-01T12:00:00.000Z',
      regionPreviewMemoryItemId: '11111111-1111-4111-8111-111111111111'
    })
    expect(fields.contentText).toBeTruthy()
    expect(fields.contentTruncated).toBe(true)
    expect(fields.note).toBeNull()
    expect(fields.folderPath).toBeNull()
    expect(fields.sourceTitle).toBe('Example Page')
    expect(fields.domain).toBe('example.com')
    expect(fields.url).toBe('https://example.com/a')
    expect(fields.primaryTimeLabelKey).toBe('vault_hover_label_saved_at')
    expect(fields.primaryTimeValue).toBeTruthy()
    expect(fields.updatedTimeValue).toBeNull()
    expect(fields.regionPreviewMemoryItemId).toBe('11111111-1111-4111-8111-111111111111')
  })

  it('书签：标题 + 文件夹 + 收藏于；更新不同时显示更新于；sourceTitle 恒 null', () => {
    const fields = buildVaultHoverDetailFields({
      kind: 'bookmark',
      title: 'My bookmark',
      note: 'why saved',
      url: 'https://docs.example.com/path',
      sourceTitle: 'should ignore',
      folderPath: 'Bookmarks Bar / Study',
      savedAtIso: '2026-03-01T08:00:00.000Z',
      updatedAtIso: '2026-03-10T08:00:00.000Z'
    })
    expect(fields.contentText).toBe('My bookmark')
    expect(fields.contentTruncated).toBe(false)
    expect(fields.note).toBe('why saved')
    expect(fields.sourceTitle).toBeNull()
    expect(fields.folderPath).toBe('Bookmarks Bar / Study')
    expect(fields.primaryTimeLabelKey).toBe('vault_hover_label_bookmarked_at')
    expect(fields.updatedTimeValue).toBeTruthy()
    expect(fields.regionPreviewMemoryItemId).toBeNull()
  })

  it('合成书签 chromeOnly：出卡字段正确且不查框选图', () => {
    const fields = buildVaultHoverDetailFields({
      kind: 'bookmark',
      title: 'Chrome only',
      note: 'aligned note',
      url: 'https://chrome-only.example/',
      folderPath: 'Other Bookmarks / Inbox',
      savedAtIso: '2026-04-01T00:00:00.000Z',
      chromeOnly: true,
      regionPreviewMemoryItemId: '22222222-2222-4222-8222-222222222222'
    })
    expect(fields.contentText).toBe('Chrome only')
    expect(fields.note).toBe('aligned note')
    expect(fields.sourceTitle).toBeNull()
    expect(fields.folderPath).toBe('Other Bookmarks / Inbox')
    expect(fields.domain).toBe('chrome-only.example')
    expect(fields.primaryTimeLabelKey).toBe('vault_hover_label_bookmarked_at')
    expect(fields.regionPreviewMemoryItemId).toBeNull()
  })
})
