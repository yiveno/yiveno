/**
 * AppModal：原生 dialog showModal + closedby；loading 禁关；describedby。
 * Teleport → body 后 DOM 在 document，不在挂载 root。
 */

import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

import { createApp, h, nextTick, ref, type App } from 'vue'
import { afterEach, describe, expect, it, vi } from 'vitest'

import AppModal from '@/ui/AppModal.vue'

type MountResult = {
  app: App
  root: HTMLElement
  onClose: ReturnType<typeof vi.fn>
}

/** Teleport 后弹层在 body。 */
function findDialog(): HTMLDialogElement | null {
  return document.body.querySelector('dialog.app-modal')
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
    document.body.innerHTML = ''
  })

  it('Teleport 到 body；原生 dialog + ::backdrop 顶偏移（非 place-items center）', async () => {
    const m = mountModal({})
    mounts.push(m)
    await nextTick()
    await nextTick()
    const dialog = findDialog()
    expect(dialog).toBeTruthy()
    expect(dialog?.tagName).toBe('DIALOG')
    expect(dialog?.open).toBe(true)
    expect(m.root.contains(dialog)).toBe(false)
    expect(document.body.contains(dialog)).toBe(true)
    const src = readFileSync(resolve(import.meta.dirname, 'AppModal.vue'), 'utf8')
    expect(src).toMatch(/<Teleport\s+to="body">/)
    expect(src).toMatch(/showModal\(/)
    expect(src).toMatch(/closedby/)
    expect(src).toMatch(/::backdrop/)
    expect(src).toMatch(/max\(var\(--space-xl\),\s*12vh\)/)
    expect(src).toMatch(/\.app-modal\[open\]\s*\{[\s\S]*?display:\s*flex/)
    expect(src).toMatch(/\.app-modal\s*\{[\s\S]*?overflow:\s*hidden/)
    expect(src).toMatch(/\.app-modal__body\s*\{[\s\S]*?min-height:\s*0/)
    expect(src).toMatch(/\.app-modal__body\s*\{[\s\S]*?overflow:\s*hidden\s+auto/)
    expect(src).not.toMatch(/v-show\s*=\s*["']open["']/)
    expect(src).not.toMatch(/place-items:\s*center\s*;/)
    expect(src).not.toMatch(/use-modal-focus-trap/)
  })

  it('description 时 aria-describedby 指向可见描述节点', async () => {
    const m = mountModal({ description: 'Visible help copy' })
    mounts.push(m)
    await nextTick()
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
    await nextTick()
    const dialog = findDialog()
    expect(dialog?.getAttribute('aria-describedby')).toBe('sign-out-copy')
    expect(document.body.querySelector('#sign-out-copy')?.textContent).toContain('keep local')
  })

  it('关闭后焦点还原到打开前触发钮', async () => {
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

    open.value = true
    await nextTick()
    await nextTick()
    const dialog = findDialog()
    expect(dialog?.open).toBe(true)

    open.value = false
    await nextTick()
    await nextTick()
    expect(document.activeElement).toBe(trigger)
  })

  it('默认 closedby=closerequest（禁光驱退，允 Esc）', async () => {
    const m = mountModal({})
    mounts.push(m)
    await nextTick()
    await nextTick()
    expect(findDialog()?.getAttribute('closedby')).toBe('closerequest')
  })

  it('closeOnBackdrop=true → closedby=any', async () => {
    const m = mountModal({ closeOnBackdrop: true })
    mounts.push(m)
    await nextTick()
    await nextTick()
    expect(findDialog()?.getAttribute('closedby')).toBe('any')
  })

  it('loading → closedby=none；cancel 被拦截', async () => {
    const m = mountModal({ loading: true, closeOnBackdrop: true })
    mounts.push(m)
    await nextTick()
    await nextTick()
    const dialog = findDialog()
    expect(dialog?.getAttribute('closedby')).toBe('none')
    const cancel = new Event('cancel', { cancelable: true })
    dialog?.dispatchEvent(cancel)
    expect(cancel.defaultPrevented).toBe(true)
    expect(m.onClose).not.toHaveBeenCalled()
  })

  it('原生 close 事件 → emit close', async () => {
    const m = mountModal({})
    mounts.push(m)
    await nextTick()
    await nextTick()
    const dialog = findDialog()
    expect(dialog?.open).toBe(true)
    dialog?.close()
    await nextTick()
    expect(m.onClose).toHaveBeenCalledTimes(1)
  })
})
