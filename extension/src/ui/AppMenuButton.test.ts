/**
 * AppMenuButton 键盘：方向键打开/移动/循环、Esc/选中回焦。
 * 用 createApp 挂载（仓内尚无 @vue/test-utils）。
 * happy-dom 无 Popover API：桩 show/hide/toggle + toggle 事件（同 AccentPicker）。
 */

import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { createApp, h, nextTick, type App } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import AppMenuButton from '@/ui/AppMenuButton.vue'

describe('AppMenuButton 样式契约（F3/F6）', () => {
  it('菜单项 min-height 40px；面板限宽；label 可截断', () => {
    const source = readFileSync(resolve(import.meta.dirname, 'AppMenuButton.vue'), 'utf8')
    expect(source).toMatch(/\.app-menu-button__item\s*\{[\s\S]*?min-height:\s*40px/)
    expect(source).toContain('max-width: min(20rem, calc(100vw - 2 * var(--space-md)))')
    expect(source).toMatch(/\.app-menu-button__label\s*\{[\s\S]*?min-width:\s*0/)
    expect(source).toMatch(/\.app-menu-button__label\s*\{[\s\S]*?text-overflow:\s*ellipsis/)
    expect(source).toMatch(/\.app-menu-button__item\s*\{[\s\S]*?white-space:\s*normal/)
  })

  it('触发钮圆角 --radius；含 tonal/text；disabled 蒙版滤镜；无悬停预展开', () => {
    const source = readFileSync(resolve(import.meta.dirname, 'AppMenuButton.vue'), 'utf8')
    expect(source).toMatch(
      /\.app-menu-button__trigger\s*\{[\s\S]*?border-radius:\s*var\(--radius\)/
    )
    expect(source).toContain('.app-menu-button__trigger--tonal')
    expect(source).toContain('.app-menu-button__trigger--text')
    expect(source).toMatch(
      /\.app-menu-button__trigger:disabled\s*\{[\s\S]*?filter:\s*var\(--disabled-filter\)/s
    )
    expect(source).not.toMatch(
      /\.app-menu-button__trigger:disabled\s*\{[\s\S]*?background:\s*var\(--surface-chrome\)/s
    )
    expect(source).not.toContain('pointerenter')
    expect(source).not.toContain('scheduleOpen')
    expect(source).not.toContain('APP_HOVER_MENU')
  })
})

type MountResult = {
  app: App
  root: HTMLElement
  onSelect: ReturnType<typeof vi.fn>
}

function mountMenu(options?: { items?: Array<{ id: string; label: string }> }): MountResult {
  const root = document.createElement('div')
  document.body.appendChild(root)
  const onSelect = vi.fn()
  const app = createApp({
    render() {
      return h(AppMenuButton, {
        label: 'Export',
        items: options?.items ?? [
          { id: 'md', label: 'Markdown' },
          { id: 'json', label: 'JSON' },
          { id: 'csv', label: 'CSV' }
        ],
        onSelect
      })
    }
  })
  app.mount(root)
  return { app, root, onSelect }
}

function trigger(root: HTMLElement): HTMLButtonElement {
  const button = root.querySelector<HTMLButtonElement>('.app-menu-button__trigger')
  expect(button).toBeTruthy()
  return button!
}

function menuItems(root: HTMLElement): HTMLButtonElement[] {
  return [...root.querySelectorAll<HTMLButtonElement>('.app-menu-button__item')]
}

function panel(root: HTMLElement): HTMLElement {
  const el = root.querySelector<HTMLElement>('.app-menu-button__panel')
  expect(el).toBeTruthy()
  return el!
}

function expectMenuOpen(root: HTMLElement, isOpen: boolean): void {
  const btn = trigger(root)
  expect(btn.getAttribute('aria-expanded')).toBe(isOpen ? 'true' : 'false')
  expect(panel(root).getAttribute('data-test-open')).toBe(isOpen ? '1' : null)
}

describe('AppMenuButton 键盘与回焦', () => {
  const mounts: MountResult[] = []

  beforeEach(() => {
    function dispatchToggle(el: HTMLElement, newState: 'open' | 'closed'): void {
      const oldState = newState === 'open' ? 'closed' : 'open'
      el.dispatchEvent(
        Object.assign(new Event('toggle'), { newState, oldState }) as Event & {
          newState: string
          oldState: string
        }
      )
    }
    HTMLElement.prototype.showPopover = vi.fn(function (this: HTMLElement) {
      this.setAttribute('data-test-open', '1')
      dispatchToggle(this, 'open')
    })
    HTMLElement.prototype.hidePopover = vi.fn(function (this: HTMLElement) {
      this.removeAttribute('data-test-open')
      dispatchToggle(this, 'closed')
    })
    HTMLElement.prototype.togglePopover = vi.fn(function (this: HTMLElement) {
      if (this.getAttribute('data-test-open') === '1') {
        this.hidePopover()
        return false
      }
      this.showPopover()
      return true
    })
  })

  afterEach(() => {
    for (const m of mounts.splice(0)) {
      m.app.unmount()
      m.root.remove()
    }
    Reflect.deleteProperty(HTMLElement.prototype, 'showPopover')
    Reflect.deleteProperty(HTMLElement.prototype, 'hidePopover')
    Reflect.deleteProperty(HTMLElement.prototype, 'togglePopover')
  })

  it('ArrowDown 打开并聚焦第一项；ArrowUp 打开并聚焦最后一项', async () => {
    const m = mountMenu()
    mounts.push(m)
    await nextTick()

    const btn = trigger(m.root)
    btn.focus()
    btn.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }))
    await nextTick()

    let items = menuItems(m.root)
    expect(items).toHaveLength(3)
    expectMenuOpen(m.root, true)
    expect(document.activeElement).toBe(items[0])

    items[0]!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    await nextTick()
    expectMenuOpen(m.root, false)
    expect(document.activeElement).toBe(btn)

    btn.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true }))
    await nextTick()
    items = menuItems(m.root)
    expect(document.activeElement).toBe(items[2])
  })

  it('菜单内 ArrowDown/ArrowUp 首尾停住；Home/End 到首尾', async () => {
    const m = mountMenu()
    mounts.push(m)
    await nextTick()

    const btn = trigger(m.root)
    btn.focus()
    btn.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }))
    await nextTick()

    const items = menuItems(m.root)
    items[0]!.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }))
    expect(document.activeElement).toBe(items[1])

    items[1]!.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }))
    expect(document.activeElement).toBe(items[2])

    items[2]!.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }))
    expect(document.activeElement).toBe(items[2])

    items[2]!.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true }))
    expect(document.activeElement).toBe(items[1])

    items[1]!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Home', bubbles: true }))
    expect(document.activeElement).toBe(items[0])

    items[0]!.dispatchEvent(new KeyboardEvent('keydown', { key: 'End', bubbles: true }))
    expect(document.activeElement).toBe(items[2])
  })

  it('Esc 关闭后焦点回触发器', async () => {
    const m = mountMenu()
    mounts.push(m)
    await nextTick()

    const btn = trigger(m.root)
    btn.focus()
    btn.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }))
    await nextTick()

    const items = menuItems(m.root)
    items[0]!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    await nextTick()

    expectMenuOpen(m.root, false)
    expect(document.activeElement).toBe(btn)
  })

  it('选中项后关闭并回焦触发器', async () => {
    const m = mountMenu()
    mounts.push(m)
    await nextTick()

    const btn = trigger(m.root)
    btn.focus()
    btn.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }))
    await nextTick()

    const items = menuItems(m.root)
    items[1]!.click()
    await nextTick()

    expect(m.onSelect).toHaveBeenCalledWith('json')
    expectMenuOpen(m.root, false)
    expect(document.activeElement).toBe(btn)
  })

  it('点击打开不自动抢焦点进菜单', async () => {
    const m = mountMenu()
    mounts.push(m)
    await nextTick()

    const btn = trigger(m.root)
    btn.focus()
    btn.click()
    await nextTick()

    expectMenuOpen(m.root, true)
    expect(menuItems(m.root)).toHaveLength(3)
    expect(document.activeElement).toBe(btn)
  })

  it('面板为 popover=auto + 触发器 anchor-name；基座禁 display、仅 :popover-open 设 flex', () => {
    const source = readFileSync(resolve(import.meta.dirname, 'AppMenuButton.vue'), 'utf8')
    expect(source).toContain('popover="auto"')
    expect(source).toContain('anchor-name: var(--app-menu-anchor)')
    expect(source).toContain('position-anchor: var(--app-menu-anchor)')
    const base = source.match(/\.app-menu-button__panel\s*\{[^}]*\}/)?.[0]
    expect(base).toBeTruthy()
    expect(base).not.toMatch(/\bdisplay\s*:/)
    expect(source).toMatch(/\.app-menu-button__panel:popover-open\s*\{[\s\S]*?display:\s*flex/)
    expect(source).not.toContain('onDocumentPointerDown')
    expect(source).not.toContain('bindDocumentListeners')
  })
})
