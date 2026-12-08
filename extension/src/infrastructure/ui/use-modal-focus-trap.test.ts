import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import {
  bindModalFocusTrap,
  ensureModalFocusRestoreTracking,
  getFocusableElements,
  handleTabTrap,
  resetModalFocusStateForTest,
  resolveModalRestoreFocus
} from '@/infrastructure/ui/use-modal-focus-trap'

describe('use-modal-focus-trap', () => {
  beforeEach(() => {
    document.body.innerHTML = ''
    resetModalFocusStateForTest()
  })

  afterEach(() => {
    resetModalFocusStateForTest()
  })

  it('getFocusableElements 收集 button 与 textarea', () => {
    const container = document.createElement('div')
    container.innerHTML =
      '<button type="button">A</button><button type="button" disabled>B</button><textarea></textarea>'
    document.body.appendChild(container)

    const focusable = getFocusableElements(container)
    expect(focusable).toHaveLength(2)
    expect(focusable[0]?.textContent).toBe('A')
  })

  it('getFocusableElements 忽略 hidden 与 aria-hidden', () => {
    const container = document.createElement('div')
    container.innerHTML =
      '<button type="button">A</button><button type="button" hidden>B</button><button type="button" aria-hidden="true">C</button>'
    document.body.appendChild(container)

    const focusable = getFocusableElements(container)
    expect(focusable).toHaveLength(1)
    expect(focusable[0]?.textContent).toBe('A')
  })

  it('Shift+Tab 在首项时循环到末项', () => {
    const container = document.createElement('div')
    container.innerHTML = '<button type="button">A</button><button type="button">B</button>'
    document.body.appendChild(container)
    const [first, last] = getFocusableElements(container)
    first?.focus()

    const event = new KeyboardEvent('keydown', { key: 'Tab', shiftKey: true, bubbles: true })
    const preventDefault = vi.spyOn(event, 'preventDefault')
    handleTabTrap(event, container)

    expect(preventDefault).toHaveBeenCalled()
    expect(document.activeElement).toBe(last)
  })

  it('Tab 在末项时循环到首项', () => {
    const container = document.createElement('div')
    container.innerHTML = '<button type="button">A</button><button type="button">B</button>'
    document.body.appendChild(container)
    const [first, last] = getFocusableElements(container)
    last?.focus()

    const event = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true })
    const preventDefault = vi.spyOn(event, 'preventDefault')
    handleTabTrap(event, container)

    expect(preventDefault).toHaveBeenCalled()
    expect(document.activeElement).toBe(first)
  })

  it('焦点在容器外时 Tab 拉回首项；Shift+Tab 拉回末项', () => {
    const outside = document.createElement('button')
    outside.type = 'button'
    outside.textContent = 'outside'
    document.body.appendChild(outside)

    const container = document.createElement('div')
    container.innerHTML = '<button type="button">A</button><button type="button">B</button>'
    document.body.appendChild(container)
    const [first, last] = getFocusableElements(container)

    outside.focus()
    const tabIn = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true })
    const preventTab = vi.spyOn(tabIn, 'preventDefault')
    handleTabTrap(tabIn, container)
    expect(preventTab).toHaveBeenCalled()
    expect(document.activeElement).toBe(first)

    outside.focus()
    const shiftTab = new KeyboardEvent('keydown', { key: 'Tab', shiftKey: true, bubbles: true })
    const preventShift = vi.spyOn(shiftTab, 'preventDefault')
    handleTabTrap(shiftTab, container)
    expect(preventShift).toHaveBeenCalled()
    expect(document.activeElement).toBe(last)
  })

  it('bindModalFocusTrap 关闭后还原焦点', () => {
    const trigger = document.createElement('button')
    trigger.type = 'button'
    trigger.textContent = 'open'
    document.body.appendChild(trigger)
    trigger.focus()

    const container = document.createElement('div')
    container.innerHTML = '<button type="button">inside</button>'
    document.body.appendChild(container)

    const release = bindModalFocusTrap(container)
    expect(document.activeElement?.textContent).toBe('inside')

    release()
    expect(document.activeElement).toBe(trigger)
  })

  it('异步打开：触发钮已失焦落 body 时仍还原到打开前元素', () => {
    ensureModalFocusRestoreTracking()
    const trigger = document.createElement('button')
    trigger.type = 'button'
    trigger.textContent = 'open'
    document.body.appendChild(trigger)
    trigger.focus()
    expect(resolveModalRestoreFocus()).toBe(trigger)

    // 模拟 busy 禁用后焦点落到 body（异步打开常见路径）
    trigger.disabled = true
    document.body.focus?.()
    if (document.activeElement !== document.body) {
      ;(document.activeElement as HTMLElement | null)?.blur?.()
    }
    expect(
      document.activeElement === document.body ||
        document.activeElement === document.documentElement
    ).toBe(true)

    const container = document.createElement('div')
    container.innerHTML = '<button type="button">inside</button>'
    document.body.appendChild(container)
    const restoreFocusTo = resolveModalRestoreFocus()
    expect(restoreFocusTo).toBe(trigger)

    const release = bindModalFocusTrap(container, { restoreFocusTo })
    expect(document.activeElement?.textContent).toBe('inside')

    trigger.disabled = false
    release()
    expect(document.activeElement).toBe(trigger)
  })

  it('嵌套 Modal：内层关闭只还原到外层打开前记录的对应层', () => {
    const outerTrigger = document.createElement('button')
    outerTrigger.type = 'button'
    outerTrigger.textContent = 'outer-trigger'
    document.body.appendChild(outerTrigger)
    outerTrigger.focus()

    const outer = document.createElement('div')
    outer.innerHTML = '<button type="button">outer-a</button><button type="button">outer-b</button>'
    document.body.appendChild(outer)
    const releaseOuter = bindModalFocusTrap(outer)
    const outerFirst = getFocusableElements(outer)[0]
    expect(document.activeElement).toBe(outerFirst)

    const innerTrigger = getFocusableElements(outer)[1]
    innerTrigger?.focus()

    const inner = document.createElement('div')
    inner.innerHTML = '<button type="button">inner</button>'
    document.body.appendChild(inner)
    const releaseInner = bindModalFocusTrap(inner)
    expect(document.activeElement?.textContent).toBe('inner')

    releaseInner()
    expect(document.activeElement).toBe(innerTrigger)

    releaseOuter()
    expect(document.activeElement).toBe(outerTrigger)
  })

  it('bind 后 document Tab 在焦点逃出时拉回容器', () => {
    const outside = document.createElement('button')
    outside.type = 'button'
    outside.textContent = 'outside'
    document.body.appendChild(outside)

    const container = document.createElement('div')
    container.innerHTML = '<button type="button">A</button><button type="button">B</button>'
    document.body.appendChild(container)

    const release = bindModalFocusTrap(container)
    const [first] = getFocusableElements(container)
    outside.focus()

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }))
    expect(document.activeElement).toBe(first)

    release()
  })
})
