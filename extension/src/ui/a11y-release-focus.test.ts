/**
 * releaseFocusFromSubtree：隐藏前移焦；隐藏后 activeElement 不在 aria-hidden 子树。
 */
import { describe, expect, it } from 'vitest'

import { isActiveElementInsideAriaHidden, releaseFocusFromSubtree } from '@/ui/a11y-release-focus'

describe('releaseFocusFromSubtree', () => {
  it('焦点在子树内 → 移到 fallback；再挂 aria-hidden 后不在 hidden 子树', () => {
    document.body.innerHTML = ''
    const wrap = document.createElement('div')
    const input = document.createElement('input')
    input.className = 'app-input__control'
    wrap.appendChild(input)
    const trigger = document.createElement('button')
    trigger.type = 'button'
    document.body.append(wrap, trigger)

    input.focus()
    expect(document.activeElement).toBe(input)

    expect(releaseFocusFromSubtree(wrap, trigger)).toBe(true)
    expect(document.activeElement).toBe(trigger)

    wrap.setAttribute('aria-hidden', 'true')
    expect(isActiveElementInsideAriaHidden()).toBe(false)
  })

  it('无 fallback → blur；挂 aria-hidden 后 activeElement 不在子树', () => {
    document.body.innerHTML = ''
    const wrap = document.createElement('div')
    const input = document.createElement('input')
    wrap.appendChild(input)
    document.body.appendChild(wrap)

    input.focus()
    expect(releaseFocusFromSubtree(wrap, null)).toBe(true)
    wrap.setAttribute('aria-hidden', 'true')
    expect(wrap.contains(document.activeElement)).toBe(false)
    expect(isActiveElementInsideAriaHidden()).toBe(false)
  })

  it('焦点本就不在子树 → 不动作', () => {
    document.body.innerHTML = ''
    const wrap = document.createElement('div')
    const input = document.createElement('input')
    wrap.appendChild(input)
    const outside = document.createElement('button')
    document.body.append(wrap, outside)
    outside.focus()
    expect(releaseFocusFromSubtree(wrap, null)).toBe(false)
    expect(document.activeElement).toBe(outside)
  })
})
