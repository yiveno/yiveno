/**
 * DetailNoteFormModal：新增/编辑保存、空草稿直关、有草稿抛弃、无修改不写库、失败保留、字数上限。
 */
import { createApp, h, nextTick, type App } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const addNoteEntryMock = vi.fn()
const updateNoteEntryMock = vi.fn()

vi.mock('@/infrastructure/i18n/t', () => ({
  t: (key: string) => key
}))

vi.mock('@/infrastructure/i18n/memory-error', () => ({
  tMemoryError: (code: string) => `err:${code}`
}))

vi.mock('@/infrastructure/messaging/background-client', () => ({
  addNoteEntry: (...args: unknown[]) => addNoteEntryMock(...args),
  updateNoteEntry: (...args: unknown[]) => updateNoteEntryMock(...args)
}))

import DetailNoteFormModal from '@/pages/detail/DetailNoteFormModal.vue'

type MountResult = {
  app: App
  root: HTMLElement
  onClose: ReturnType<typeof vi.fn>
  onSaved: ReturnType<typeof vi.fn>
}

function mountModal(props: {
  mode: 'add' | 'edit'
  initialBody?: string
  noteEntryId?: string
  clientMax?: number
}): MountResult {
  const root = document.createElement('div')
  document.body.appendChild(root)
  const onClose = vi.fn()
  const onSaved = vi.fn()
  const app = createApp({
    render() {
      return h(DetailNoteFormModal, {
        open: true,
        mode: props.mode,
        contextTitle: 'Context title for note',
        memoryItemId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
        clientMax: props.clientMax ?? 500,
        ...(props.noteEntryId != null ? { noteEntryId: props.noteEntryId } : {}),
        ...(props.initialBody != null ? { initialBody: props.initialBody } : {}),
        onClose,
        onSaved
      })
    }
  })
  app.mount(root)
  return { app, root, onClose, onSaved }
}

function modalRoot(): HTMLElement {
  return document.body
}

function findButtonByLabel(label: string): HTMLButtonElement {
  const buttons = [...modalRoot().querySelectorAll('button')]
  const match = buttons.find(button => button.textContent?.trim() === label)
  expect(match, `button ${label}`).toBeTruthy()
  return match as HTMLButtonElement
}

/** 关闭入口只留右上 X（aria-label=common_close） */
function findCloseButton(): HTMLButtonElement {
  const match = [...modalRoot().querySelectorAll('button')].find(
    button => button.getAttribute('aria-label') === 'common_close'
  )
  expect(match, 'close button').toBeTruthy()
  return match as HTMLButtonElement
}

function findBody(): HTMLTextAreaElement {
  const area = modalRoot().querySelector('#detail-note-form-body')
  expect(area).toBeTruthy()
  return area as HTMLTextAreaElement
}

/** 确认层是否可见：AppModal 用 v-show，看抛弃确认钮所在 dialog 的 display。 */
function discardConfirmVisible(): boolean {
  const confirmBtn = [...modalRoot().querySelectorAll('button')].find(
    button => button.textContent?.trim() === 'detail_note_discard_confirm'
  )
  if (!confirmBtn) {
    return false
  }
  const dialog = confirmBtn.closest('dialog')
  if (!(dialog instanceof HTMLElement)) {
    return false
  }
  return dialog.style.display !== 'none' && getComputedStyle(dialog).display !== 'none'
}

async function setDraft(value: string): Promise<void> {
  const el = findBody()
  el.value = value
  el.dispatchEvent(new Event('input', { bubbles: true }))
  await nextTick()
}

/** 原生 dialog 走 cancel/closedby，不靠 document keydown。 */
async function pressEscape(): Promise<void> {
  const dialog = modalRoot().querySelector('dialog.app-modal')
  expect(dialog).toBeTruthy()
  dialog?.dispatchEvent(new Event('cancel', { bubbles: true, cancelable: true }))
  // AppModal cancel → 若未 preventDefault，UA 会 close；测试环境补发 close。
  if (dialog instanceof HTMLDialogElement && dialog.open) {
    dialog.close()
  }
  await nextTick()
  await nextTick()
}

describe('DetailNoteFormModal', () => {
  const mounts: MountResult[] = []

  beforeEach(() => {
    addNoteEntryMock.mockReset()
    updateNoteEntryMock.mockReset()
  })

  afterEach(() => {
    for (const m of mounts.splice(0)) {
      m.app.unmount()
      m.root.remove()
    }
  })

  it('打开时展示上下文行并聚焦输入框', async () => {
    const m = mountModal({ mode: 'add' })
    mounts.push(m)
    await nextTick()
    expect(modalRoot().textContent).toContain('Context title for note')
    expect(document.activeElement).toBe(findBody())
  })

  it('新增：空草稿取消/Esc 直接关闭', async () => {
    const m = mountModal({ mode: 'add' })
    mounts.push(m)
    await nextTick()
    await nextTick()
    findCloseButton().dispatchEvent(new MouseEvent('click', { bubbles: true }))
    await nextTick()
    expect(m.onClose).toHaveBeenCalledTimes(1)
    expect(discardConfirmVisible()).toBe(false)

    m.onClose.mockClear()
    // 父仍传 open=true（单测不回写）；再 Esc 应再次走 handleClose → emit close
    await pressEscape()
    expect(m.onClose).toHaveBeenCalledTimes(1)
  })

  it('新增：有草稿取消先确认抛弃；确认后关闭；保留则继续', async () => {
    const m = mountModal({ mode: 'add' })
    mounts.push(m)
    await setDraft('draft text')
    expect(findBody().value).toBe('draft text')
    findCloseButton().dispatchEvent(new MouseEvent('click', { bubbles: true }))
    await nextTick()
    await nextTick()
    expect(m.onClose).not.toHaveBeenCalled()
    await vi.waitFor(() => expect(discardConfirmVisible()).toBe(true))

    findButtonByLabel('detail_note_discard_keep').dispatchEvent(
      new MouseEvent('click', { bubbles: true })
    )
    await nextTick()
    await nextTick()
    expect(discardConfirmVisible()).toBe(false)
    expect(findBody().value).toBe('draft text')

    findCloseButton().dispatchEvent(new MouseEvent('click', { bubbles: true }))
    await nextTick()
    await nextTick()
    await vi.waitFor(() => expect(discardConfirmVisible()).toBe(true))
    findButtonByLabel('detail_note_discard_confirm').dispatchEvent(
      new MouseEvent('click', { bubbles: true })
    )
    await nextTick()
    expect(m.onClose).toHaveBeenCalledTimes(1)
  })

  it('新增：保存成功 emit saved+close；失败保留草稿不关', async () => {
    addNoteEntryMock.mockResolvedValueOnce({ ok: false, errorCode: 'MEMORY_OPERATION_FAILED' })
    const m = mountModal({ mode: 'add' })
    mounts.push(m)
    await setDraft('hello')
    findButtonByLabel('selection_toolbar_note_save').click()
    await vi.waitFor(() => expect(addNoteEntryMock).toHaveBeenCalled())
    await nextTick()
    expect(m.onClose).not.toHaveBeenCalled()
    expect(m.onSaved).not.toHaveBeenCalled()
    expect(findBody().value).toBe('hello')
    expect(modalRoot().textContent).toContain('err:MEMORY_OPERATION_FAILED')

    addNoteEntryMock.mockResolvedValueOnce({ ok: true, item: { id: 'x' } })
    findButtonByLabel('selection_toolbar_note_save').click()
    await vi.waitFor(() => expect(m.onSaved).toHaveBeenCalled())
    expect(m.onSaved).toHaveBeenCalledWith({ mode: 'add' })
    expect(m.onClose).toHaveBeenCalled()
  })

  it('编辑：无修改取消不写库不确认', async () => {
    const m = mountModal({
      mode: 'edit',
      noteEntryId: 'n1',
      initialBody: 'same body'
    })
    mounts.push(m)
    await nextTick()
    expect(findBody().value).toBe('same body')
    findCloseButton().click()
    await nextTick()
    expect(m.onClose).toHaveBeenCalledTimes(1)
    expect(updateNoteEntryMock).not.toHaveBeenCalled()
    expect(discardConfirmVisible()).toBe(false)
  })

  it('编辑：有修改保存成功；字数上限 maxlength 与提示', async () => {
    updateNoteEntryMock.mockResolvedValue({ ok: true, item: { id: 'x' } })
    const m = mountModal({
      mode: 'edit',
      noteEntryId: 'n1',
      initialBody: 'old',
      clientMax: 10
    })
    mounts.push(m)
    await nextTick()
    expect(findBody().getAttribute('maxlength')).toBe('10')
    await setDraft('changed ok')
    expect(modalRoot().textContent).toContain('detail_note_form_limit')
    findButtonByLabel('selection_toolbar_note_save').click()
    await vi.waitFor(() => expect(updateNoteEntryMock).toHaveBeenCalled())
    expect(updateNoteEntryMock).toHaveBeenCalledWith(
      expect.objectContaining({ noteEntryId: 'n1', body: 'changed ok' })
    )
    expect(m.onSaved).toHaveBeenCalledWith({ mode: 'edit', noteEntryId: 'n1' })
  })
})
