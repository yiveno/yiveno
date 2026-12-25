/**
 * DetailNoteTimeline：折叠节点、直接删除离场、进场契约。
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

import { createApp, nextTick, type App } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const listNoteEntriesMock = vi.fn()
const addNoteEntryMock = vi.fn()
const updateNoteEntryMock = vi.fn()
const deleteNoteEntryMock = vi.fn()

vi.mock('@/infrastructure/messaging/background-client', () => ({
  listNoteEntries: (...args: unknown[]) => listNoteEntriesMock(...args),
  addNoteEntry: (...args: unknown[]) => addNoteEntryMock(...args),
  updateNoteEntry: (...args: unknown[]) => updateNoteEntryMock(...args),
  deleteNoteEntry: (...args: unknown[]) => deleteNoteEntryMock(...args)
}))

vi.mock('@/infrastructure/i18n/t', () => ({
  getUILanguage: () => 'en-US',
  t: (key: string, subs?: string[]) => (subs?.length ? `${key}:${subs.join(',')}` : key)
}))

vi.mock('@/infrastructure/i18n/memory-error', () => ({
  tMemoryError: (code: string) => `err:${code}`
}))

import DetailNoteTimeline from '@/pages/detail/DetailNoteTimeline.vue'

const SOURCE = readFileSync(resolve(import.meta.dirname, 'DetailNoteTimeline.vue'), 'utf8')

type MountResult = { app: App; root: HTMLElement }

function entry(partial: { id: string; body: string; createdAt: string; updatedAt?: string }) {
  return {
    id: partial.id,
    ownerId: '22222222-2222-4222-8222-222222222222',
    anchorKind: 'memory_item' as const,
    memoryItemId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    urlKey: null,
    url: null,
    body: partial.body,
    createdAt: partial.createdAt,
    updatedAt: partial.updatedAt ?? partial.createdAt,
    deletedAt: null,
    origin: 'user_detail' as const
  }
}

function fiveEntries() {
  return [
    entry({ id: '1', body: 'n1', createdAt: '2026-12-18T10:00:00.000Z' }),
    entry({ id: '2', body: 'n2', createdAt: '2026-12-17T10:00:00.000Z' }),
    entry({ id: '3', body: 'n3', createdAt: '2026-12-16T10:00:00.000Z' }),
    entry({ id: '4', body: 'n4', createdAt: '2026-12-15T10:00:00.000Z' }),
    entry({ id: '5', body: 'n5', createdAt: '2026-12-14T10:00:00.000Z' })
  ]
}

function mountTimeline(memoryItemId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'): MountResult {
  const root = document.createElement('div')
  document.body.appendChild(root)
  const app = createApp(DetailNoteTimeline, {
    memoryItemId,
    clientMax: 500,
    contextTitle: 'Timeline context title'
  })
  app.mount(root)
  return { app, root }
}

async function waitReady(root: HTMLElement): Promise<void> {
  await vi.waitFor(
    () => {
      expect(root.querySelector('.detail-note-loading')).toBeNull()
    },
    { timeout: 2000 }
  )
  await nextTick()
}

function entryItems(root: HTMLElement): NodeListOf<Element> {
  return root.querySelectorAll('.detail-note-item:not(.detail-note-item--skeleton)')
}

describe('DetailNoteTimeline 行为', () => {
  const mounts: MountResult[] = []

  beforeEach(() => {
    listNoteEntriesMock.mockReset()
    addNoteEntryMock.mockReset()
    updateNoteEntryMock.mockReset()
    deleteNoteEntryMock.mockReset()
    listNoteEntriesMock.mockResolvedValue({ ok: true, noteEntries: [] })
    deleteNoteEntryMock.mockResolvedValue({ ok: true })
  })

  afterEach(() => {
    for (const m of mounts.splice(0)) {
      m.app.unmount()
      m.root.remove()
    }
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  it('≤3 条不渲染折叠节点；>3 默认 3 条 + 折叠；展开收起终态', async () => {
    listNoteEntriesMock.mockResolvedValue({
      ok: true,
      noteEntries: fiveEntries().slice(0, 3)
    })
    const m3 = mountTimeline()
    mounts.push(m3)
    await waitReady(m3.root)
    expect(m3.root.querySelector('.detail-note-fold')).toBeNull()
    expect(entryItems(m3.root)).toHaveLength(3)
    m3.app.unmount()
    m3.root.remove()
    mounts.pop()

    listNoteEntriesMock.mockResolvedValue({ ok: true, noteEntries: fiveEntries() })
    const m = mountTimeline()
    mounts.push(m)
    await waitReady(m.root)
    expect(entryItems(m.root)).toHaveLength(3)
    const fold = m.root.querySelector('.detail-note-fold') as HTMLButtonElement
    const head = m.root.querySelector('.detail-note-head') as HTMLElement
    expect(fold).toBeTruthy()
    expect(head.contains(fold)).toBe(true)
    expect(m.root.querySelector('.detail-note-list .detail-note-fold')).toBeNull()
    expect(fold.getAttribute('aria-expanded')).toBe('false')
    expect(fold.getAttribute('aria-label')).toContain('detail_note_fold_remaining')
    expect(fold.getAttribute('aria-label')).toContain('2')
    expect(m.root.querySelector('.detail-note-expand-list')).toBeNull()

    fold.click()
    await nextTick()
    await vi.waitFor(() => {
      expect(entryItems(m.root)).toHaveLength(5)
    })
    expect(fold.getAttribute('aria-expanded')).toBe('true')
    expect(fold.getAttribute('aria-label')).toContain('detail_note_fold_collapse')
    expect(fold.classList.contains('detail-note-fold--expanded')).toBe(true)
    // 双态单入口：同一 expand_more + 翻转 class
    expect(SOURCE).toContain('name="expand_more"')
    expect(SOURCE).toContain('ui-dual-toggle-chevron--expanded')

    fold.click()
    await nextTick()
    await vi.waitFor(() => {
      expect(entryItems(m.root)).toHaveLength(3)
    })
    expect(fold.getAttribute('aria-expanded')).toBe('false')
  })

  it('连点展开收起不残留中间条数与 phase class', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    listNoteEntriesMock.mockResolvedValue({ ok: true, noteEntries: fiveEntries() })
    const m = mountTimeline()
    mounts.push(m)
    await waitReady(m.root)
    const fold = m.root.querySelector('.detail-note-fold') as HTMLButtonElement
    fold.click()
    await nextTick()
    fold.click()
    await nextTick()
    fold.click()
    await nextTick()
    fold.click()
    await nextTick()
    await vi.advanceTimersByTimeAsync(900)
    await nextTick()
    expect(entryItems(m.root)).toHaveLength(3)
    expect(m.root.querySelector('.detail-note-list--expanding')).toBeNull()
    expect(m.root.querySelector('.detail-note-list--collapsing')).toBeNull()
  })

  it('收起过渡：高度与淡出同帧；非 absolute；相邻 margin 可收到 0', async () => {
    listNoteEntriesMock.mockResolvedValue({ ok: true, noteEntries: fiveEntries() })
    const m = mountTimeline()
    mounts.push(m)
    await waitReady(m.root)
    const fold = m.root.querySelector('.detail-note-fold') as HTMLButtonElement
    fold.click()
    await nextTick()
    await vi.waitFor(() => {
      expect(entryItems(m.root)).toHaveLength(5)
    })

    fold.click()
    await nextTick()
    expect(m.root.querySelector('.detail-note-list--collapsing')).toBeTruthy()
    expect(m.root.querySelector('.detail-note-item-leave-active')).toBeTruthy()

    // 进/离场高度：interpolate-size + Transition 类；禁 JS 量高；禁 absolute leave
    expect(SOURCE).toContain('interpolate-size: allow-keywords')
    expect(SOURCE).toContain('onBeforeLeave')
    expect(SOURCE).not.toContain('onBeforeEnter')
    expect(SOURCE).not.toContain('clearItemSizeInline')
    expect(SOURCE).toContain('height var(--detail-note-dur)')
    expect(SOURCE).toContain('margin-block-start var(--detail-note-dur)')
    expect(SOURCE).toContain('.detail-note-item + .detail-note-item')
    expect(SOURCE).toMatch(/\.detail-note-list \{[^}]*gap:\s*0/)
    expect(SOURCE).not.toMatch(/\.detail-note-item-leave-active \{[^}]*position:\s*absolute/)
  })

  it('新增进场：弹窗保存后 ink/pop 契约并 reload', async () => {
    listNoteEntriesMock.mockResolvedValue({ ok: true, noteEntries: [] })
    addNoteEntryMock.mockResolvedValue({
      ok: true,
      item: { id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa' }
    })
    const m = mountTimeline()
    mounts.push(m)
    await waitReady(m.root)
    ;(m.root.querySelector('.detail-note-empty--action') as HTMLButtonElement).click()
    await nextTick()
    const textarea = document.querySelector('#detail-note-form-body') as HTMLTextAreaElement
    expect(textarea).toBeTruthy()
    textarea.value = 'hello note'
    textarea.dispatchEvent(new Event('input', { bubbles: true }))
    await nextTick()
    const save = Array.from(document.body.querySelectorAll('button')).find(b =>
      b.textContent?.includes('selection_toolbar_note_save')
    ) as HTMLButtonElement
    listNoteEntriesMock.mockResolvedValue({
      ok: true,
      noteEntries: [entry({ id: 'new', body: 'hello note', createdAt: '2026-12-18T12:00:00.000Z' })]
    })
    save.click()
    await vi.waitFor(() => {
      expect(addNoteEntryMock).toHaveBeenCalled()
    })
    await waitReady(m.root)
    expect(SOURCE).toContain('DetailNoteFormModal')
    expect(SOURCE).toContain('detail-note-item--ink')
    expect(SOURCE).toContain('detail-note-dot--pop')
    expect(SOURCE).toContain('NOTE_INK_DUR_MS = 560')
    expect(SOURCE).not.toContain('detail-note-compose')
    expect(listNoteEntriesMock.mock.calls.length).toBeGreaterThanOrEqual(2)
  })

  it('点删除立即 API + 离场；无待删除/撤销', async () => {
    listNoteEntriesMock.mockResolvedValue({
      ok: true,
      noteEntries: [entry({ id: 'd1', body: 'bye', createdAt: '2026-12-18T10:00:00.000Z' })]
    })
    deleteNoteEntryMock.mockResolvedValue({ ok: true })
    const m = mountTimeline()
    mounts.push(m)
    await waitReady(m.root)
    expect(entryItems(m.root)).toHaveLength(1)
    ;(m.root.querySelector('[aria-label="detail_note_delete_aria"]') as HTMLButtonElement).click()
    await nextTick()
    expect(deleteNoteEntryMock).toHaveBeenCalledWith(expect.objectContaining({ noteEntryId: 'd1' }))
    expect(m.root.querySelector('[aria-label="detail_note_undo"]')).toBeNull()
    expect(SOURCE).not.toContain('pendingDeleteId')
    expect(SOURCE).not.toContain('PENDING_DELETE_MS')
    expect(SOURCE).not.toContain('undoPendingDelete')
    expect(SOURCE).not.toContain('detail-note-item-actions--undo')
    expect(SOURCE).not.toContain('detail-note-item--pending-delete')
    expect(SOURCE).toContain('deletingIds')
    await vi.waitFor(() => {
      expect(entryItems(m.root)).toHaveLength(0)
    })
  })

  it('连续删除多条：各自立即 API，不互相阻塞', async () => {
    listNoteEntriesMock.mockResolvedValue({
      ok: true,
      noteEntries: [
        entry({ id: 'a', body: 'a', createdAt: '2026-12-18T10:00:00.000Z' }),
        entry({ id: 'b', body: 'b', createdAt: '2026-12-17T10:00:00.000Z' })
      ]
    })
    deleteNoteEntryMock.mockResolvedValue({ ok: true })
    const m = mountTimeline()
    mounts.push(m)
    await waitReady(m.root)
    const dels = Array.from(
      m.root.querySelectorAll('[aria-label="detail_note_delete_aria"]')
    ) as HTMLButtonElement[]
    expect(dels.length).toBe(2)
    dels[0]!.click()
    dels[1]!.click()
    await nextTick()
    await vi.waitFor(() => {
      expect(deleteNoteEntryMock).toHaveBeenCalledWith(
        expect.objectContaining({ noteEntryId: 'a' })
      )
      expect(deleteNoteEntryMock).toHaveBeenCalledWith(
        expect.objectContaining({ noteEntryId: 'b' })
      )
    })
    expect(deleteNoteEntryMock).toHaveBeenCalledTimes(2)
  })

  it('删除最新节点后实心点落到下一条', async () => {
    listNoteEntriesMock.mockResolvedValue({
      ok: true,
      noteEntries: [
        entry({ id: 'a', body: 'alpha-latest', createdAt: '2026-12-18T10:00:00.000Z' }),
        entry({ id: 'b', body: 'bravo-next', createdAt: '2026-12-17T10:00:00.000Z' })
      ]
    })
    deleteNoteEntryMock.mockResolvedValue({ ok: true })
    const m = mountTimeline()
    mounts.push(m)
    await waitReady(m.root)
    expect(m.root.querySelector('.detail-note-item--latest')?.textContent).toContain('alpha-latest')
    ;(m.root.querySelector('[aria-label="detail_note_delete_aria"]') as HTMLButtonElement).click()
    await nextTick()
    await vi.waitFor(() => {
      const latest = Array.from(m.root.querySelectorAll('.detail-note-item--latest')).filter(
        el => !el.classList.contains('detail-note-item-leave-active')
      )
      expect(latest).toHaveLength(1)
      expect(latest[0]?.textContent).toContain('bravo-next')
      expect(SOURCE).toContain("el.classList.remove('detail-note-item--latest')")
    })
  })

  it('prefers-reduced-motion：展开收起直接终态，无 phase class', async () => {
    const matchMedia = vi.fn().mockImplementation((query: string) => ({
      matches: query.includes('prefers-reduced-motion'),
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(),
      onchange: null
    }))
    vi.stubGlobal('matchMedia', matchMedia)

    listNoteEntriesMock.mockResolvedValue({ ok: true, noteEntries: fiveEntries() })
    const m = mountTimeline()
    mounts.push(m)
    await waitReady(m.root)
    const fold = m.root.querySelector('.detail-note-fold') as HTMLButtonElement
    fold.click()
    await nextTick()
    expect(entryItems(m.root)).toHaveLength(5)
    expect(m.root.querySelector('.detail-note-list--expanding')).toBeNull()
    fold.click()
    await nextTick()
    expect(entryItems(m.root)).toHaveLength(3)
    expect(m.root.querySelector('.detail-note-list--collapsing')).toBeNull()
  })

  it('折叠入口契约：标题行 / AppIconButton / ≤3 不渲染 / 不进时间轴', () => {
    expect(SOURCE).toContain('detail-note-head-actions')
    expect(SOURCE).toContain('detail-note-fold')
    expect(SOURCE).toContain('ui-dual-toggle-chevron--expanded')
    expect(SOURCE).not.toContain('detail-note-expand-list')
    expect(SOURCE).not.toContain('detail-note-fold-hit')
    expect(SOURCE).not.toContain('detail-note-fold-label')
    expect(SOURCE).toContain('NOTE_ENTER_DUR_MS = 240')
    expect(SOURCE).toContain('NOTE_LEAVE_DUR_MS = 200')
    expect(SOURCE).not.toContain('PENDING_DELETE_MS')
    expect(SOURCE).toContain('deletingIds')
    expect(SOURCE).toContain('--detail-note-dot-offset')
    expect(SOURCE).toContain('prefers-reduced-motion')
  })

  it('竖线跟下一节点时序：rail-sync / --rail-stagger-i；收起过程不立刻 rail-end', async () => {
    expect(SOURCE).toContain('detail-note-item--rail-end')
    expect(SOURCE).toContain('detail-note-item--rail-sync')
    expect(SOURCE).toContain('isRailEnd')
    expect(SOURCE).toContain('railStaggerForNext')
    expect(SOURCE).toContain('railConnectsToAnimatingNext')
    expect(SOURCE).toContain('--rail-stagger-i')
    expect(SOURCE).toContain('--rail-scale')
    expect(SOURCE).not.toContain('isRailGrow')
    expect(SOURCE).not.toContain('detail-note-rail-grow')
    expect(SOURCE).not.toContain('detail-note-item--rail-grow')
    expect(SOURCE).toContain('detail-note-item-leave-to .detail-note-rail::after')
    expect(SOURCE).toContain('scaleY(var(--rail-scale')
    // 条目断线不依赖 :last-child（骨架除外）
    expect(SOURCE).not.toMatch(/\.detail-note-item:last-child \.detail-note-rail::after/)

    listNoteEntriesMock.mockResolvedValue({ ok: true, noteEntries: fiveEntries() })
    const m = mountTimeline()
    mounts.push(m)
    await waitReady(m.root)
    // 收起态：第三条为 rail-end
    const items = entryItems(m.root)
    expect(items).toHaveLength(3)
    expect(items[2]?.classList.contains('detail-note-item--rail-end')).toBe(true)

    const fold = m.root.querySelector('.detail-note-fold') as HTMLButtonElement
    fold.click()
    await nextTick()
    await vi.waitFor(() => {
      expect(entryItems(m.root)).toHaveLength(5)
    })
    const expanded = entryItems(m.root)
    expect(expanded[2]?.classList.contains('detail-note-item--rail-end')).toBe(false)
    expect(expanded[4]?.classList.contains('detail-note-item--rail-end')).toBe(true)
    // expanding：连接至进入集的节点带 rail-sync（含原末条→下一节点）
    const list = m.root.querySelector('.detail-note-list')
    if (list?.classList.contains('detail-note-list--expanding')) {
      expect(expanded[2]?.classList.contains('detail-note-item--rail-sync')).toBe(true)
    }

    fold.click()
    await nextTick()
    // 收起过程：存活末条不立刻 rail-end（线段与离场节点同步回缩）
    expect(m.root.querySelector('.detail-note-list--collapsing')).toBeTruthy()
    const collapsingItems = entryItems(m.root)
    // TransitionGroup 可能仍含 leave 节点；存活前 3 条中末条不应 rail-end
    const staying = Array.from(collapsingItems).filter(
      el => !el.classList.contains('detail-note-item-leave-active')
    )
    if (staying.length >= 3) {
      expect(staying[2]?.classList.contains('detail-note-item--rail-end')).toBe(false)
      expect(staying[2]?.classList.contains('detail-note-item--rail-sync')).toBe(true)
    }
    await vi.waitFor(() => {
      expect(entryItems(m.root)).toHaveLength(3)
    })
    expect(entryItems(m.root)[2]?.classList.contains('detail-note-item--rail-end')).toBe(true)
  })

  it('版式与 icon 优先不回归', () => {
    expect(SOURCE).toContain('grid-template-columns: var(--detail-note-time-col)')
    expect(SOURCE).toContain('name="edit_note"')
    expect(SOURCE).toContain('ui-dual-toggle-chevron--expanded')
    expect(SOURCE).toContain('detail-note-head-actions')
    expect(SOURCE).toMatch(/\.detail-note \{[\s\S]*?padding: var\(--space-md\);/)
    expect(SOURCE).toContain('gap: var(--space-md)')
    expect(SOURCE).toContain('column-gap: var(--space-sm)')
  })

  it('展示态：无容器内 compose/edit；弹窗承接新增编辑', () => {
    expect(SOURCE).toContain('DetailNoteFormModal')
    expect(SOURCE).toContain('openAddForm')
    expect(SOURCE).toContain('openEditForm')
    expect(SOURCE).not.toContain('detail-note-compose')
    expect(SOURCE).not.toContain('revealFormBlock')
    expect(SOURCE).not.toContain('ensureBlockFullyVisible')
    expect(SOURCE).toContain('--detail-note-scroll-cap')
    expect(SOURCE).toContain('scrollCapPx')
  })

  it('附注高度模型：顶边+卡片底净空实测；展开前封顶；禁定高/vh 减法', () => {
    expect(SOURCE).toContain('detail-note-scroll')
    expect(SOURCE).toContain('measureCap')
    expect(SOURCE).toContain('measureClearanceBelowNote')
    expect(SOURCE).not.toContain('measureFollowingBlockHeight')
    expect(SOURCE).toContain('measureMinCapHeight')
    expect(SOURCE).toContain('bindCapObservers')
    expect(SOURCE).toContain('ResizeObserver')
    expect(SOURCE).toMatch(
      /bindCapObservers[\s\S]*?\.detail-note-item,\s*\.detail-note-empty,\s*\.detail-note-loading/
    )
    expect(SOURCE).toContain('onAboveContentLoad')
    expect(SOURCE).toContain('bottomSlackPx')
    expect(SOURCE).toContain('pageOverflowPx')
    expect(SOURCE).toContain('pageScrollHeight')
    expect(SOURCE).toContain('--detail-note-cap')
    expect(SOURCE).toContain('scrollFirstNewlyExpandedIntoView')
    expect(SOURCE).toContain('scrollItemJustIntoView')
    expect(SOURCE).toContain('isFullyOutsideScrollPort')
    expect(SOURCE).not.toContain('scrollExpandedTailIntoView')
    expect(SOURCE).toContain('scrollNewEntryIntoViewIfNeeded')
    expect(SOURCE).toContain('展开前先封顶')
    expect(SOURCE).toMatch(/\.detail-note-scroll \{[^}]*overflow:\s*hidden auto/)
    expect(SOURCE).toMatch(/\.detail-note-scroll \{[^}]*min-height:\s*0/)
    expect(SOURCE).toMatch(/max-height:\s*var\(--detail-note-cap,\s*100vh\)/)
    expect(SOURCE).not.toMatch(/\.detail-note \{[^}]*^\s*height:\s*100vh/m)
    expect(SOURCE).not.toMatch(/scrollbar-gutter:\s*stable/)
    expect(SOURCE).not.toMatch(/height:\s*calc\(\s*100vh/)
    expect(SOURCE).toContain('附注→卡片底')
    expect(SOURCE).toContain('取下限，允许页面滚动')
    expect(SOURCE).toContain('禁止滚到时间轴最底部')
    expect(SOURCE).toContain('不跳顶不跳底')
  })

  it('正文操作：首行对齐 + 展开全文 icon + 预留操作宽', () => {
    expect(SOURCE).toContain('detail-note-body-clip')
    expect(SOURCE).toContain('detail-note-body-toggle')
    expect(SOURCE).toContain('ui-dual-toggle-chevron--expanded')
    expect(SOURCE).toContain('detail_note_expand_body')
    expect(SOURCE).toContain('detail_note_collapse_body')
    expect(SOURCE).toContain(':aria-expanded="expandedBodies.has(entry.id)"')
    expect(SOURCE).toContain('--detail-note-action-size')
    expect(SOURCE).toContain('var(--detail-note-action-size) * 2 + var(--space-xs)')
    expect(SOURCE).toContain(
      'var(--text-body) * var(--leading-relaxed) - var(--detail-note-action-size)'
    )
    expect(SOURCE).toContain('column-gap: var(--space-sm)')
    // 展开全文不得再渲染文案节点（仅 aria/title 用 key）
    expect(SOURCE).not.toContain("{{ t('detail_note_expand_body') }}")
    expect(SOURCE).not.toContain("{{ t('detail_note_collapse_body') }}")
  })

  it('已编辑并入时间列：无正文下「已编辑」；两行预留；title/aria', async () => {
    expect(SOURCE).not.toContain("t('detail_note_edited')")
    expect(SOURCE).not.toContain('detail-note-edited')
    expect(SOURCE).toContain('detail-note-time__edited')
    expect(SOURCE).toContain('detail-note-time__edited--spacer')
    expect(SOURCE).toContain('timeColumnA11y')
    expect(SOURCE).toContain('detail_note_created_at_title')
    expect(SOURCE).toContain('detail_note_edited_at_title')
    expect(SOURCE).toContain('grid-template-rows:')

    listNoteEntriesMock.mockResolvedValue({
      ok: true,
      noteEntries: [
        entry({
          id: 'e1',
          body: 'edited body',
          createdAt: '2026-12-18T10:00:00.000Z',
          updatedAt: '2026-12-18T12:00:00.000Z'
        }),
        entry({ id: 'e2', body: 'plain', createdAt: '2026-12-17T10:00:00.000Z' })
      ]
    })
    const m = mountTimeline()
    mounts.push(m)
    await waitReady(m.root)
    const times = m.root.querySelectorAll('.detail-note-time')
    expect(times.length).toBe(2)
    const editedCol = times[0] as HTMLElement
    const plainCol = times[1] as HTMLElement
    expect(
      editedCol.querySelector('.detail-note-time__edited:not(.detail-note-time__edited--spacer)')
    ).toBeTruthy()
    expect(plainCol.querySelector('.detail-note-time__edited--spacer')).toBeTruthy()
    expect(editedCol.getAttribute('title')).toContain('detail_note_created_at_title')
    expect(editedCol.getAttribute('title')).toContain('detail_note_edited_at_title')
    expect(editedCol.getAttribute('aria-label')).toBe(editedCol.getAttribute('title'))
    expect(plainCol.getAttribute('title')).toContain('detail_note_created_at_title')
    expect(plainCol.getAttribute('title')).not.toContain('detail_note_edited_at_title')
    expect(editedCol.getAttribute('tabindex')).toBe('0')
    expect(m.root.textContent).not.toContain('detail_note_edited')
  })

  it('竖线圆心相接：向下伸出 = gap + line-top，不得只 -space-md', () => {
    expect(SOURCE).toContain('--detail-note-line-span-below')
    expect(SOURCE).toContain('var(--space-md) + var(--detail-note-line-top)')
    expect(SOURCE).toContain('bottom: calc(-1 * var(--detail-note-line-span-below))')
    expect(SOURCE).not.toMatch(
      /\.detail-note-rail::after \{[\s\S]*?bottom: calc\(-1 \* var\(--space-md\)\)/
    )
    expect(SOURCE).toContain('top: var(--detail-note-line-top)')
    expect(SOURCE).toContain('margin-block-start: var(--detail-note-dot-offset)')
  })
})
