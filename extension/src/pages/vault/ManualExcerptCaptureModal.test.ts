/**
 * ManualExcerptCaptureModal：空正文禁用、附注可选、duplicate/失败保留草稿、成功 emit saved。
 */
import { createApp, h, nextTick, type App } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const captureManualTextExcerptMock = vi.fn()

vi.mock('@/infrastructure/i18n/t', () => ({
  t: (key: string) => key
}))

vi.mock('@/infrastructure/messaging/background-client', () => ({
  captureManualTextExcerpt: (...args: unknown[]) => captureManualTextExcerptMock(...args)
}))

import ManualExcerptCaptureModal from '@/pages/vault/ManualExcerptCaptureModal.vue'

type MountResult = {
  app: App
  root: HTMLElement
  onClose: ReturnType<typeof vi.fn>
  onSaved: ReturnType<typeof vi.fn>
}

function mountModal(): MountResult {
  const root = document.createElement('div')
  document.body.appendChild(root)
  const onClose = vi.fn()
  const onSaved = vi.fn()
  const app = createApp({
    render() {
      return h(ManualExcerptCaptureModal, {
        open: true,
        onClose,
        onSaved
      })
    }
  })
  app.mount(root)
  return { app, root, onClose, onSaved }
}

/** AppModal Teleport → body。 */
function modalRoot(): HTMLElement {
  return document.body
}

function findSaveButton(): HTMLButtonElement {
  const buttons = [...modalRoot().querySelectorAll('button')]
  const save = buttons.find(button => button.textContent?.trim() === 'manual_excerpt_save')
  expect(save).toBeTruthy()
  return save as HTMLButtonElement
}

function findBody(): HTMLTextAreaElement {
  const area = modalRoot().querySelector('#manual-excerpt-body')
  expect(area).toBeTruthy()
  return area as HTMLTextAreaElement
}

function findSource(): HTMLInputElement {
  const input = modalRoot().querySelector('.manual-excerpt-source-input input.app-input__control')
  expect(input).toBeTruthy()
  return input as HTMLInputElement
}

function findNote(): HTMLTextAreaElement {
  const area = modalRoot().querySelector('#manual-excerpt-note')
  expect(area).toBeTruthy()
  return area as HTMLTextAreaElement
}

async function setFieldValue(
  el: HTMLInputElement | HTMLTextAreaElement,
  value: string
): Promise<void> {
  el.value = value
  el.dispatchEvent(new Event('input', { bubbles: true }))
  await nextTick()
}

describe('ManualExcerptCaptureModal', () => {
  const mounts: MountResult[] = []

  beforeEach(() => {
    captureManualTextExcerptMock.mockReset()
  })

  afterEach(() => {
    for (const m of mounts.splice(0)) {
      m.app.unmount()
      m.root.remove()
    }
  })

  it('空正文时保存禁用', async () => {
    const m = mountModal()
    mounts.push(m)
    await nextTick()
    expect(findSaveButton().disabled).toBe(true)
  })

  it('有备注：payload 带 trim 后 note', async () => {
    captureManualTextExcerptMock.mockResolvedValue({
      ok: true,
      item: { id: 'new' },
      duplicate: false
    })
    const m = mountModal()
    mounts.push(m)
    await nextTick()

    await setFieldValue(findBody(), 'fresh text')
    await setFieldValue(findNote(), '  keep this  ')

    findSaveButton().dispatchEvent(new MouseEvent('click', { bubbles: true }))
    await nextTick()
    await Promise.resolve()
    await nextTick()

    expect(captureManualTextExcerptMock).toHaveBeenCalledWith({
      text: 'fresh text',
      note: 'keep this'
    })
    expect(m.onSaved).toHaveBeenCalledTimes(1)
  })

  it('无备注 / 纯空白：payload 不带 note 且仍可保存', async () => {
    captureManualTextExcerptMock.mockResolvedValue({
      ok: true,
      item: { id: 'new' },
      duplicate: false
    })
    const m = mountModal()
    mounts.push(m)
    await nextTick()

    await setFieldValue(findBody(), 'body only')
    await setFieldValue(findNote(), '   \n  ')

    findSaveButton().dispatchEvent(new MouseEvent('click', { bubbles: true }))
    await nextTick()
    await Promise.resolve()
    await nextTick()

    expect(captureManualTextExcerptMock).toHaveBeenCalledWith({ text: 'body only' })
    expect(m.onSaved).toHaveBeenCalledTimes(1)
  })

  it('duplicate：不关表单、保留正文/来源/备注草稿、显示 duplicate 文案', async () => {
    captureManualTextExcerptMock.mockResolvedValue({
      ok: true,
      item: { id: 'x' },
      duplicate: true
    })
    const m = mountModal()
    mounts.push(m)
    await nextTick()

    await setFieldValue(findBody(), 'same text')
    await setFieldValue(findSource(), 'meeting')
    await setFieldValue(findNote(), 'kept note')

    findSaveButton().dispatchEvent(new MouseEvent('click', { bubbles: true }))
    await nextTick()
    await Promise.resolve()
    await nextTick()

    expect(m.onSaved).not.toHaveBeenCalled()
    expect(m.onClose).not.toHaveBeenCalled()
    expect(findBody().value).toBe('same text')
    expect(findSource().value).toBe('meeting')
    expect(findNote().value).toBe('kept note')
    expect(modalRoot().textContent).toContain('manual_excerpt_duplicate')
  })

  it('失败：不关表单、保留草稿（含备注）、显示失败文案', async () => {
    captureManualTextExcerptMock.mockResolvedValue({
      ok: false,
      errorCode: 'MEMORY_OPERATION_FAILED'
    })
    const m = mountModal()
    mounts.push(m)
    await nextTick()

    await setFieldValue(findBody(), 'keep me')
    await setFieldValue(findNote(), 'keep note')

    findSaveButton().dispatchEvent(new MouseEvent('click', { bubbles: true }))
    await nextTick()
    await Promise.resolve()
    await nextTick()

    expect(m.onSaved).not.toHaveBeenCalled()
    expect(m.onClose).not.toHaveBeenCalled()
    expect(findBody().value).toBe('keep me')
    expect(findNote().value).toBe('keep note')
    expect(modalRoot().textContent).toContain('manual_excerpt_failed')
  })

  it('成功非 duplicate：emit saved 并关闭', async () => {
    captureManualTextExcerptMock.mockResolvedValue({
      ok: true,
      item: { id: 'new' },
      duplicate: false
    })
    const m = mountModal()
    mounts.push(m)
    await nextTick()

    await setFieldValue(findBody(), 'fresh text')

    findSaveButton().dispatchEvent(new MouseEvent('click', { bubbles: true }))
    await nextTick()
    await Promise.resolve()
    await nextTick()

    expect(m.onSaved).toHaveBeenCalledTimes(1)
    expect(m.onClose).toHaveBeenCalledTimes(1)
  })

  it('有草稿时点遮罩不关闭、不丢正文', async () => {
    const m = mountModal()
    mounts.push(m)
    await nextTick()

    await setFieldValue(findBody(), 'keep draft')

    const backdrop = modalRoot().querySelector('.app-modal-backdrop')
    expect(backdrop).toBeTruthy()
    backdrop!.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    await nextTick()

    expect(m.onClose).not.toHaveBeenCalled()
    expect(findBody().value).toBe('keep draft')
  })
})
