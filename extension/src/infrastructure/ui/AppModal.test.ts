/**
 * AppModal：默认禁点遮罩 / opt-in 可关 / 内容区不关 / Esc 仍关；describedby 与焦点还原。
 * Teleport → body 后 DOM 在 document，不在挂载 root。
 * 用 createApp 挂载（仓内尚无 @vue/test-utils）。
 */

import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

import { createApp, h, nextTick, ref, type App } from 'vue'
import { afterEach, describe, expect, it, vi } from 'vitest'

import AppModal from '@/infrastructure/ui/AppModal.vue'
import { resetModalFocusStateForTest } from '@/infrastructure/ui/use-modal-focus-trap'

type MountResult = {
  app: App
  root: HTMLElement
  onClose: ReturnType<typeof vi.fn>
}

/** Teleport 后弹层在 body，不在挂载 root。 */
function findDialog(): HTMLElement | null {
  return document.body.querySelector('[role="dialog"]')
}

function findBackdrop(): HTMLElement | null {
  return document.body.querySelector('.app-modal-backdrop')
}

function mountModal(props: {
  open?: boolean
  title?: string
  description?: string
  describedByIds?: string | string[]
  loading?: boolean
  closeOnEscape?: boolean
  closeOnBackdrop?: boolean
}): MountResult {
  const root = document.createElement('div')
  document.body.appendChild(root)
  const onClose = vi.fn()
  const app = createApp(AppModal, {
    open: props.open ?? true,
    title: props.title ?? 'Test modal',
    description: props.description,
    describedByIds: props.describedByIds,
    loading: props.loading ?? false,
    closeOnEscape: props.closeOnEscape ?? true,
    closeOnBackdrop: props.closeOnBackdrop ?? false,
    onClose
  })
  app.mount(root)
  return { app, root, onClose }
}

describe('AppModal 关闭交互', () => {
  const mounts: MountResult[] = []

  afterEach(() => {
    for (const m of mounts.splice(0)) {
      m.app.unmount()
      m.root.remove()
    }
    resetModalFocusStateForTest()
    document.body.innerHTML = ''
  })

  it('Teleport 到 body；竖向固定顶偏移（非 place-items center）', async () => {
    const m = mountModal({})
    mounts.push(m)
    await nextTick()
    const backdrop = findBackdrop()
    expect(backdrop).toBeTruthy()
    expect(m.root.contains(backdrop)).toBe(false)
    expect(document.body.contains(backdrop)).toBe(true)
    const src = readFileSync(resolve(import.meta.dirname, 'AppModal.vue'), 'utf8')
    expect(src).toMatch(/<Teleport\s+to="body">/)
    // 竖向顶对齐：place-items:start center 或拆写 align-items:start
    expect(src).toMatch(/place-items:\s*start\s+center|align-items:\s*start/)
    // 禁整页双向居中（place-items:center 单值）
    expect(src).not.toMatch(/place-items:\s*center\s*;/)
  })

  it('description 时 aria-describedby 指向可见描述节点', async () => {
    const m = mountModal({ description: 'Visible help copy' })
    mounts.push(m)
    await nextTick()
    const dialog = findDialog()
    const describedBy = dialog?.getAttribute('aria-describedby')
    expect(describedBy).toBeTruthy()
    const desc = document.body.querySelector(`#${CSS.escape(describedBy!)}`)
    expect(desc?.textContent).toBe('Visible help copy')
  })

  it('describedByIds 关联自定义可见说明块', async () => {
    const root = document.createElement('div')
    document.body.appendChild(root)
    const onClose = vi.fn()
    const DescribedByProbe = {
      name: 'AppModalDescribedByProbe',
      setup() {
        return () =>
          h(
            AppModal,
            {
              open: true,
              title: 'Sign out',
              describedByIds: 'sign-out-copy',
              onClose
            },
            {
              default: () => h('div', { id: 'sign-out-copy' }, 'You can keep local excerpts.')
            }
          )
      }
    }
    const app = createApp(DescribedByProbe)
    app.mount(root)
    mounts.push({ app, root, onClose })
    await nextTick()
    const dialog = findDialog()
    expect(dialog?.getAttribute('aria-describedby')).toBe('sign-out-copy')
    expect(document.body.querySelector('#sign-out-copy')?.textContent).toContain('keep local')
  })

  it('关闭后焦点还原到打开前触发钮（含打开瞬间已落 body）', async () => {
    const trigger = document.createElement('button')
    trigger.type = 'button'
    trigger.textContent = 'Open settings dialog'
    document.body.appendChild(trigger)
    trigger.focus()

    const open = ref(false)
    const root = document.createElement('div')
    document.body.appendChild(root)
    const onClose = vi.fn(() => {
      open.value = false
    })
    const FocusRestoreProbe = {
      name: 'AppModalFocusRestoreProbe',
      setup() {
        return () =>
          h(AppModal, {
            open: open.value,
            title: 'Confirm',
            description: 'Body',
            onClose
          })
      }
    }
    const app = createApp(FocusRestoreProbe)
    app.mount(root)
    mounts.push({ app, root, onClose })

    // 模拟异步：先失焦到 body，再打开
    trigger.blur()
    open.value = true
    await nextTick()
    await nextTick()
    expect(findDialog()).toBeTruthy()

    open.value = false
    await nextTick()
    await nextTick()
    expect(document.activeElement).toBe(trigger)
  })

  it('默认点遮罩本身 → 不关闭', async () => {
    const m = mountModal({})
    mounts.push(m)
    await nextTick()
    const backdrop = findBackdrop()
    expect(backdrop).toBeTruthy()
    backdrop!.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    expect(m.onClose).not.toHaveBeenCalled()
  })

  it('closeOnBackdrop=true 时点遮罩 → emit close', async () => {
    const m = mountModal({ closeOnBackdrop: true })
    mounts.push(m)
    await nextTick()
    findBackdrop()!.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    expect(m.onClose).toHaveBeenCalledTimes(1)
  })

  it('点弹窗内容区 → 不关闭', async () => {
    const m = mountModal({ closeOnBackdrop: true })
    mounts.push(m)
    await nextTick()
    const panel = document.body.querySelector('.app-modal')
    expect(panel).toBeTruthy()
    panel!.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    expect(m.onClose).not.toHaveBeenCalled()
  })

  it('Esc → 仍关闭', async () => {
    const m = mountModal({})
    mounts.push(m)
    await nextTick()
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    expect(m.onClose).toHaveBeenCalledTimes(1)
  })

  it('loading 时即便 opt-in 点遮罩也不关闭', async () => {
    const m = mountModal({ loading: true, closeOnBackdrop: true })
    mounts.push(m)
    await nextTick()
    findBackdrop()!.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    expect(m.onClose).not.toHaveBeenCalled()
  })
})
