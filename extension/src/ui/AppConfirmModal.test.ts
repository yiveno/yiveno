/**
 * AppConfirmModal：confirmDisabled 与 body+slot 并存。
 * 用 createApp 挂载（仓内尚无 @vue/test-utils）。
 */

import { createApp, h, nextTick, type App } from 'vue'
import { afterEach, describe, expect, it, vi } from 'vitest'

import AppConfirmModal from '@/ui/AppConfirmModal.vue'

type MountResult = {
  app: App
  root: HTMLElement
  onClose: ReturnType<typeof vi.fn>
  onConfirm: ReturnType<typeof vi.fn>
}

function mountConfirmModal(options: {
  confirmDisabled?: boolean
  body?: string
  slotText?: string
  confirmTone?: 'default' | 'danger'
  confirmIcon?: 'delete' | 'eraser' | 'logout'
}): MountResult {
  const root = document.createElement('div')
  document.body.appendChild(root)
  const onClose = vi.fn()
  const onConfirm = vi.fn()
  const app = createApp({
    render() {
      return h(
        AppConfirmModal,
        {
          open: true,
          title: 'Confirm title',
          body: options.body,
          confirmLabel: 'Confirm',
          cancelLabel: 'Cancel',
          confirmTone: options.confirmTone ?? 'default',
          confirmIcon: options.confirmIcon,
          confirmDisabled: options.confirmDisabled ?? false,
          onClose,
          onConfirm
        },
        options.slotText
          ? {
              default: () => h('div', { class: 'slot-probe' }, options.slotText)
            }
          : undefined
      )
    }
  })
  app.mount(root)
  return { app, root, onClose, onConfirm }
}

/** AppModal Teleport → body；在 document 上找弹层节点。 */
function modalRoot(): HTMLElement {
  return document.body
}

function findConfirmButton(): HTMLButtonElement {
  const confirm = modalRoot().querySelector(
    '[data-testid="app-confirm-modal-confirm"]'
  ) as HTMLButtonElement | null
  expect(confirm).toBeTruthy()
  return confirm as HTMLButtonElement
}

describe('AppConfirmModal confirmDisabled / slot', () => {
  const mounts: MountResult[] = []

  afterEach(() => {
    for (const m of mounts.splice(0)) {
      m.app.unmount()
      m.root.remove()
    }
  })

  it('confirmDisabled=true 时确认按钮 disabled 且点击不 emit confirm', async () => {
    const m = mountConfirmModal({ confirmDisabled: true })
    mounts.push(m)
    await nextTick()

    const confirm = findConfirmButton()
    expect(confirm.disabled).toBe(true)
    confirm.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    expect(m.onConfirm).not.toHaveBeenCalled()
  })

  it('confirmDisabled=false 时点击 emit confirm', async () => {
    const m = mountConfirmModal({ confirmDisabled: false })
    mounts.push(m)
    await nextTick()

    const confirm = findConfirmButton()
    expect(confirm.disabled).toBe(false)
    confirm.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    expect(m.onConfirm).toHaveBeenCalledTimes(1)
  })

  it('有 body 时 slot 内容仍渲染', async () => {
    const m = mountConfirmModal({
      body: 'Body copy',
      slotText: 'Consent slot'
    })
    mounts.push(m)
    await nextTick()

    expect(modalRoot().textContent).toContain('Body copy')
    expect(modalRoot().querySelector('.slot-probe')?.textContent).toBe('Consent slot')
  })

  it('仅 body 时 aria-describedby 指向可见正文', async () => {
    const m = mountConfirmModal({ body: 'Delete everything permanently.' })
    mounts.push(m)
    await nextTick()

    // 原生 <dialog> 无显式 role 属性；与 AppModal 单测同取 dialog.app-modal。
    const dialog = modalRoot().querySelector('dialog.app-modal')
    const describedBy = dialog?.getAttribute('aria-describedby')
    expect(describedBy).toBeTruthy()
    const body = modalRoot().querySelector('.app-confirm-modal__body')
    expect(body?.id).toBe(describedBy)
    expect(body?.textContent).toBe('Delete everything permanently.')
  })

  it('confirmTone=danger 时确认钮为 filled+danger+icon+文案，取消纯文案', async () => {
    const m = mountConfirmModal({
      body: 'Irreversible',
      confirmTone: 'danger',
      confirmIcon: 'delete'
    })
    mounts.push(m)
    await nextTick()

    const buttons = [...modalRoot().querySelectorAll('.app-modal__actions button')]
    const cancel = buttons[0]
    const confirm = findConfirmButton()
    expect(cancel?.className).toContain('app-button--outlined')
    expect(cancel?.className).not.toContain('app-button--danger')
    expect(cancel?.querySelector('svg.app-icon')).toBeNull()
    expect(cancel?.textContent?.trim()).toBe('Cancel')
    expect(confirm.className).toContain('app-button--filled')
    expect(confirm.className).toContain('app-button--danger')
    expect(confirm.querySelector('svg.app-icon')).toBeTruthy()
    expect(confirm.textContent?.replace(/\s+/g, ' ').trim()).toContain('Confirm')
  })

  it('非 danger 确认默认 filled、无强制 icon（页脚左取消右确认）', async () => {
    const m = mountConfirmModal({ body: 'Continue?' })
    mounts.push(m)
    await nextTick()

    const buttons = [...modalRoot().querySelectorAll('.app-modal__actions button')]
    expect(buttons).toHaveLength(2)
    expect(buttons[0]?.textContent?.trim()).toBe('Cancel')
    expect(buttons[1]?.textContent?.replace(/\s+/g, ' ').trim()).toBe('Confirm')
    expect(buttons[1]?.className).toContain('app-button--filled')
    expect(buttons[1]?.className).not.toContain('app-button--danger')
    expect(buttons[1]?.querySelector('svg.app-icon')).toBeNull()
  })

  it('危险确认打开后初焦落在取消按钮', async () => {
    const m = mountConfirmModal({
      body: 'Irreversible',
      confirmTone: 'danger',
      confirmIcon: 'eraser'
    })
    mounts.push(m)
    await nextTick()
    await nextTick()

    const actions = [...modalRoot().querySelectorAll('.app-modal__actions button')]
    const cancel = actions[0]
    expect(cancel?.textContent?.trim()).toBe('Cancel')
    // 产品契约：危险确认 DOM 序取消在前；AppConfirmModal 显式 focus 兜底（jsdom showModal 不挪焦）。
    expect(document.activeElement).toBe(cancel)
  })

  it('danger 未传 confirmIcon 时回落 delete（trash-2）', async () => {
    const m = mountConfirmModal({
      body: 'Irreversible',
      confirmTone: 'danger'
    })
    mounts.push(m)
    await nextTick()

    const confirm = findConfirmButton()
    expect(confirm.querySelector('svg.app-icon')).toBeTruthy()
    expect(confirm.textContent?.replace(/\s+/g, ' ').trim()).toContain('Confirm')
  })
})
