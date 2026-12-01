/**
 * 岔路出口 listbox：方向键索引 + aria-selected 同步（轻量挂载）。
 */

import { createApp, h, nextTick, ref, type App } from 'vue'
import { afterEach, describe, expect, it } from 'vitest'

import { resolveOutcomeExitPickIndex } from '@/pages/sidepanel/outcome-exit-picks-keyboard'

describe('resolveOutcomeExitPickIndex', () => {
  const last = 2

  it('Home/End 到首尾；ArrowDown/ArrowUp 循环', () => {
    expect(resolveOutcomeExitPickIndex({ key: 'Home', currentIndex: 1, lastIndex: last })).toBe(0)
    expect(resolveOutcomeExitPickIndex({ key: 'End', currentIndex: 0, lastIndex: last })).toBe(last)
    expect(
      resolveOutcomeExitPickIndex({ key: 'ArrowDown', currentIndex: last, lastIndex: last })
    ).toBe(0)
    expect(resolveOutcomeExitPickIndex({ key: 'ArrowUp', currentIndex: 0, lastIndex: last })).toBe(
      last
    )
    expect(resolveOutcomeExitPickIndex({ key: 'Tab', currentIndex: 0, lastIndex: last })).toBeNull()
  })
})

type MountResult = {
  app: App
  root: HTMLElement
  selectedId: ReturnType<typeof ref<string | null>>
}

/** 镜像 SidePanel outcome-exit picks：listbox + aria-selected，无 aria-pressed。 */
function mountExitPicks(): MountResult {
  const root = document.createElement('div')
  document.body.appendChild(root)
  const candidates = [
    { id: 'a', title: 'Alpha' },
    { id: 'b', title: 'Beta' },
    { id: 'c', title: 'Gamma' }
  ]
  const selectedId = ref<string | null>('a')

  function onKeyDown(event: KeyboardEvent): void {
    const currentIndex = Math.max(
      0,
      candidates.findIndex(candidate => candidate.id === selectedId.value)
    )
    const nextIndex = resolveOutcomeExitPickIndex({
      key: event.key,
      currentIndex,
      lastIndex: candidates.length - 1
    })
    if (nextIndex === null) {
      return
    }
    event.preventDefault()
    const next = candidates[nextIndex]
    if (!next) {
      return
    }
    selectedId.value = next.id
    const target = event.currentTarget
    if (!(target instanceof HTMLElement)) {
      return
    }
    target.querySelectorAll<HTMLElement>('[role="option"]')[nextIndex]?.focus()
  }

  const app = createApp({
    setup() {
      return () =>
        h(
          'div',
          {
            class: 'recall-outcome-exit__picks',
            role: 'listbox',
            onKeydown: onKeyDown
          },
          candidates.map(candidate =>
            h(
              'button',
              {
                key: candidate.id,
                type: 'button',
                class: 'recall-outcome-exit__pick',
                role: 'option',
                'aria-selected': selectedId.value === candidate.id,
                tabindex: selectedId.value === candidate.id ? 0 : -1,
                onClick: () => {
                  selectedId.value = candidate.id
                }
              },
              candidate.title
            )
          )
        )
    }
  })
  app.mount(root)
  return { app, root, selectedId }
}

describe('outcome-exit picks listbox 语义', () => {
  const mounts: MountResult[] = []

  afterEach(() => {
    for (const m of mounts.splice(0)) {
      m.app.unmount()
      m.root.remove()
    }
  })

  it('option 仅 aria-selected，无 aria-pressed；方向键同步选中与焦点', async () => {
    const m = mountExitPicks()
    mounts.push(m)
    await nextTick()

    const options = [...m.root.querySelectorAll<HTMLButtonElement>('[role="option"]')]
    expect(options).toHaveLength(3)
    for (const option of options) {
      expect(option.hasAttribute('aria-pressed')).toBe(false)
      expect(option.hasAttribute('aria-selected')).toBe(true)
    }
    expect(options[0]!.getAttribute('aria-selected')).toBe('true')

    const listbox = m.root.querySelector('[role="listbox"]')
    expect(listbox).toBeTruthy()
    options[0]!.focus()
    listbox!.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }))
    await nextTick()

    expect(m.selectedId.value).toBe('b')
    const refreshed = [...m.root.querySelectorAll<HTMLButtonElement>('[role="option"]')]
    expect(refreshed[1]!.getAttribute('aria-selected')).toBe('true')
    expect(document.activeElement).toBe(refreshed[1])

    listbox!.dispatchEvent(new KeyboardEvent('keydown', { key: 'End', bubbles: true }))
    await nextTick()
    expect(m.selectedId.value).toBe('c')
  })
})
