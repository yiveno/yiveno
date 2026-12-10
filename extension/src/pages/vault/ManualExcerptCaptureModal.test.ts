/**
 * ManualExcerptCaptureModal：空正文禁用、duplicate/失败保留草稿、成功 emit saved。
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

function findSaveButton(root: HTMLElement): HTMLButtonElement {
  const buttons = [...root.querySelectorAll('button')]
  const save = buttons.find(button => button.textContent?.trim() === 'manual_excerpt_save')
  expect(save).toBeTruthy()
  return save as HTMLButtonElement
}

function findBody(root: HTMLElement): HTMLTextAreaElement {
  const area = root.querySelector('textarea')
  expect(area).toBeTruthy()
  return area as HTMLTextAreaElement
}

function findSource(root: HTMLElement): HTMLInputElement {
  const input = root.querySelector('.manual-excerpt-source-input input.app-input__control')
  expect(input).toBeTruthy()
  return input as HTMLInputElement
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
    expect(findSaveButton(m.root).disabled).toBe(true)
  })

  it('duplicate：不关表单、保留草稿、显示 duplicate 文案', async () => {
    captureManualTextExcerptMock.mockResolvedValue({
      ok: true,
      item: { id: 'x' },
      duplicate: true
    })
    const m = mountModal()
    mounts.push(m)
    await nextTick()

    const body = findBody(m.root)
    body.value = 'same text'
    body.dispatchEvent(new Event('input', { bubbles: true }))
    findSource(m.root).value = 'meeting'
    findSource(m.root).dispatchEvent(new Event('input', { bubbles: true }))
    await nextTick()

    findSaveButton(m.root).dispatchEvent(new MouseEvent('click', { bubbles: true }))
    await nextTick()
    await Promise.resolve()
    await nextTick()

    expect(m.onSaved).not.toHaveBeenCalled()
    expect(m.onClose).not.toHaveBeenCalled()
    expect(findBody(m.root).value).toBe('same text')
    expect(findSource(m.root).value).toBe('meeting')
    expect(m.root.textContent).toContain('manual_excerpt_duplicate')
  })

  it('失败：不关表单、保留草稿、显示失败文案', async () => {
    captureManualTextExcerptMock.mockResolvedValue({
      ok: false,
      errorCode: 'MEMORY_OPERATION_FAILED'
    })
    const m = mountModal()
    mounts.push(m)
    await nextTick()

    const body = findBody(m.root)
    body.value = 'keep me'
    body.dispatchEvent(new Event('input', { bubbles: true }))
    await nextTick()

    findSaveButton(m.root).dispatchEvent(new MouseEvent('click', { bubbles: true }))
    await nextTick()
    await Promise.resolve()
    await nextTick()

    expect(m.onSaved).not.toHaveBeenCalled()
    expect(m.onClose).not.toHaveBeenCalled()
    expect(findBody(m.root).value).toBe('keep me')
    expect(m.root.textContent).toContain('manual_excerpt_failed')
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

    const body = findBody(m.root)
    body.value = 'fresh text'
    body.dispatchEvent(new Event('input', { bubbles: true }))
    await nextTick()

    findSaveButton(m.root).dispatchEvent(new MouseEvent('click', { bubbles: true }))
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

    const body = findBody(m.root)
    body.value = 'keep draft'
    body.dispatchEvent(new Event('input', { bubbles: true }))
    await nextTick()

    const backdrop = m.root.querySelector('.app-modal-backdrop')
    expect(backdrop).toBeTruthy()
    backdrop!.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    await nextTick()

    expect(m.onClose).not.toHaveBeenCalled()
    expect(findBody(m.root).value).toBe('keep draft')
  })
})
