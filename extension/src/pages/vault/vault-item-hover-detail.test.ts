import { beforeEach, describe, expect, it, vi } from 'vitest'

import {
  buildVaultHoverDetailFields,
  createVaultHoverDetailController,
  placeVaultHoverDetailCard,
  resolveBookmarkFolderPath,
  resolveChromeIdForVaultFolderPath,
  shouldShowVaultHoverUpdatedAt,
  truncateVaultHoverContent,
  VAULT_HOVER_DETAIL_LEAVE_GRACE_MS,
  VAULT_HOVER_DETAIL_SHOW_DELAY_MS,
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

describe('placeVaultHoverDetailCard', () => {
  const viewport = { top: 0, left: 0, right: 800, bottom: 600, width: 800, height: 600 }

  it('下方空间足够 → below；top = anchor.bottom + 8；left 对齐锚点', () => {
    const placed = placeVaultHoverDetailCard({
      viewport,
      anchor: new DOMRect(100, 80, 220, 48),
      cardHeightEstimate: 200
    })
    expect(placed.side).toBe('below')
    expect(placed.top).toBe(80 + 48 + 8)
    expect(placed.bottom).toBeUndefined()
    expect(placed.left).toBe(100)
    expect(placed.left).toBeGreaterThanOrEqual(8)
    expect(placed.left + placed.width).toBeLessThanOrEqual(800 - 8 + 0.5)
    expect(placed.arrowOffsetX).toBe(24)
  })

  it('下方不够且上方更大 → above；用 bottom 定位', () => {
    const placed = placeVaultHoverDetailCard({
      viewport,
      anchor: new DOMRect(40, 520, 200, 48),
      cardHeightEstimate: 280
    })
    expect(placed.side).toBe('above')
    expect(placed.top).toBeUndefined()
    expect(placed.bottom).toBe(600 - 520 + 8)
    expect(placed.maxHeight).toBeGreaterThan(0)
    expect(placed.left).toBeGreaterThanOrEqual(8)
  })

  it('贴左边缘时 left 夹紧到视口内', () => {
    const placed = placeVaultHoverDetailCard({
      viewport,
      anchor: new DOMRect(-40, 100, 180, 40),
      cardWidth: 360
    })
    expect(placed.side).toBe('below')
    expect(placed.left).toBe(8)
    expect(placed.left + placed.width).toBeLessThanOrEqual(800 - 8 + 0.5)
  })

  it('贴右边缘时 left 夹紧不溢出', () => {
    const narrow = { top: 0, left: 0, right: 400, bottom: 700, width: 400, height: 700 }
    const placed = placeVaultHoverDetailCard({
      viewport: narrow,
      anchor: new DOMRect(300, 100, 180, 40),
      cardWidth: 360
    })
    expect(placed.left).toBeGreaterThanOrEqual(8)
    expect(placed.left + placed.width).toBeLessThanOrEqual(400 - 8 + 0.5)
    expect(placed.width).toBeLessThanOrEqual(400 - 16)
    // 夹紧后箭头相对卡左缘仍落在卡内
    expect(placed.arrowOffsetX).toBeGreaterThanOrEqual(8)
    expect(placed.arrowOffsetX).toBeLessThanOrEqual(placed.width - 8)
  })
})

describe('createVaultHoverDetailController', () => {
  it('悬停延迟后才显示；移出宽限后消失；快速划过不闪', () => {
    vi.useFakeTimers()
    const onShow = vi.fn()
    const onHide = vi.fn()
    const controller = createVaultHoverDetailController({
      showDelayMs: VAULT_HOVER_DETAIL_SHOW_DELAY_MS,
      leaveGraceMs: VAULT_HOVER_DETAIL_LEAVE_GRACE_MS
    })

    controller.enter('card-a', onShow)
    vi.advanceTimersByTime(VAULT_HOVER_DETAIL_SHOW_DELAY_MS - 20)
    expect(onShow).not.toHaveBeenCalled()
    controller.leave('card-a', onHide)
    vi.advanceTimersByTime(VAULT_HOVER_DETAIL_SHOW_DELAY_MS + VAULT_HOVER_DETAIL_LEAVE_GRACE_MS)
    expect(onShow).not.toHaveBeenCalled()
    expect(onHide).not.toHaveBeenCalled()

    controller.enter('card-a', onShow)
    vi.advanceTimersByTime(VAULT_HOVER_DETAIL_SHOW_DELAY_MS)
    expect(onShow).toHaveBeenCalledTimes(1)

    controller.leave('card-a', onHide)
    vi.advanceTimersByTime(VAULT_HOVER_DETAIL_LEAVE_GRACE_MS - 10)
    expect(onHide).not.toHaveBeenCalled()
    // 宽限内回入：不闪灭
    controller.enter('card-a', onShow)
    vi.advanceTimersByTime(VAULT_HOVER_DETAIL_LEAVE_GRACE_MS)
    expect(onHide).not.toHaveBeenCalled()

    controller.leave('card-a', onHide)
    vi.advanceTimersByTime(VAULT_HOVER_DETAIL_LEAVE_GRACE_MS)
    expect(onHide).toHaveBeenCalledTimes(1)

    vi.useRealTimers()
  })

  it('聚焦路径与悬停同控制器：enter 出卡、leave 消失', () => {
    vi.useFakeTimers()
    const onShow = vi.fn()
    const onHide = vi.fn()
    const controller = createVaultHoverDetailController({ showDelayMs: 100, leaveGraceMs: 50 })
    controller.enter('focus-card', onShow)
    vi.advanceTimersByTime(100)
    expect(onShow).toHaveBeenCalledTimes(1)
    controller.leave('focus-card', onHide)
    vi.advanceTimersByTime(50)
    expect(onHide).toHaveBeenCalledTimes(1)
    vi.useRealTimers()
  })

  it('已有卡 visible 时换卡立即 onShow，不重走 delay', () => {
    vi.useFakeTimers()
    const onShowA = vi.fn()
    const onShowB = vi.fn()
    const controller = createVaultHoverDetailController({
      showDelayMs: VAULT_HOVER_DETAIL_SHOW_DELAY_MS,
      leaveGraceMs: VAULT_HOVER_DETAIL_LEAVE_GRACE_MS
    })

    controller.enter('card-a', onShowA)
    vi.advanceTimersByTime(VAULT_HOVER_DETAIL_SHOW_DELAY_MS)
    expect(onShowA).toHaveBeenCalledTimes(1)
    expect(controller.getVisibleCardId()).toBe('card-a')

    // 换到 B：立即显示，不推进定时器
    controller.enter('card-b', onShowB)
    expect(onShowB).toHaveBeenCalledTimes(1)
    expect(controller.getVisibleCardId()).toBe('card-b')
    vi.advanceTimersByTime(VAULT_HOVER_DETAIL_SHOW_DELAY_MS)
    expect(onShowB).toHaveBeenCalledTimes(1)

    vi.useRealTimers()
  })
})
