/**
 * 岔路出口 listbox：方向键索引 + aria-selected 同步（轻量挂载）。
 */

import { createApp, h, nextTick, ref, type App } from 'vue'
import { afterEach, describe, expect, it } from 'vitest'

import {
  resolveOutcomeExitCurrentIndex,
  resolveOutcomeExitPickIndex,
  resolveOutcomeExitTabbableIndex
} from '@/pages/sidepanel/outcome-exit-picks-keyboard'

describe('resolveOutcomeExitPickIndex', () => {
  const last = 2

  it('Home/End 到首尾；ArrowDown/ArrowUp 首尾停住不循环', () => {
    expect(resolveOutcomeExitPickIndex({ key: 'Home', currentIndex: 1, lastIndex: last })).toBe(0)
    expect(resolveOutcomeExitPickIndex({ key: 'End', currentIndex: 0, lastIndex: last })).toBe(last)
    expect(
      resolveOutcomeExitPickIndex({ key: 'ArrowDown', currentIndex: last, lastIndex: last })
    ).toBe(last)
    expect(resolveOutcomeExitPickIndex({ key: 'ArrowUp', currentIndex: 0, lastIndex: last })).toBe(
      0
    )
    expect(resolveOutcomeExitPickIndex({ key: 'Tab', currentIndex: 0, lastIndex: last })).toBeNull()
  })
})

describe('resolveOutcomeExitTabbableIndex', () => {
  const ids = ['a', 'b', 'c'] as const

  it('选中在候选内用其下标；否则与 null 均回退 0', () => {
    expect(resolveOutcomeExitTabbableIndex({ selectedId: 'b', candidateIds: ids })).toBe(1)
    expect(resolveOutcomeExitTabbableIndex({ selectedId: null, candidateIds: ids })).toBe(0)
    expect(resolveOutcomeExitTabbableIndex({ selectedId: 'missing', candidateIds: ids })).toBe(0)
  })
})

type MountResult = {
  app: App
  root: HTMLElement
  selectedId: ReturnType<typeof ref<string | null>>
}

/**
 * 镜像 SidePanel outcome-exit picks：listbox + aria-selected；
 * tabindex 用可 Tab 下标；方向键 currentIndex 以焦点 option 为准。
 */
function mountExitPicks(initialSelected: string | null = 'a'): MountResult {
  const root = document.createElement('div')
  document.body.appendChild(root)
  const candidates = [
    { id: 'a', title: 'Alpha' },
    { id: 'b', title: 'Beta' },
    { id: 'c', title: 'Gamma' }
  ]
  const selectedId = ref<string | null>(initialSelected)

  function onKeyDown(event: KeyboardEvent): void {
    const listbox = event.currentTarget
    if (!(listbox instanceof HTMLElement)) {
      return
    }
    const candidateIds = candidates.map(candidate => candidate.id)
    const currentIndex = resolveOutcomeExitCurrentIndex({
      eventTarget: event.target,
      listbox,
      selectedId: selectedId.value,
      candidateIds
    })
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
    listbox.querySelectorAll<HTMLElement>('[role="option"]')[nextIndex]?.focus()
  }

  const app = createApp({
    setup() {
      return () => {
        const candidateIds = candidates.map(candidate => candidate.id)
        const tabbableIndex = resolveOutcomeExitTabbableIndex({
          selectedId: selectedId.value,
          candidateIds
        })
        return h(
          'div',
          {
            class: 'recall-outcome-exit__picks',
            role: 'listbox',
            onKeydown: onKeyDown
          },
          candidates.map((candidate, index) =>
            h(
              'button',
              {
                key: candidate.id,
                type: 'button',
                class: 'recall-outcome-exit__pick',
                role: 'option',
                'aria-selected': selectedId.value === candidate.id,
                tabindex: index === tabbableIndex ? 0 : -1,
                onClick: () => {
                  selectedId.value = candidate.id
                }
              },
              candidate.title
            )
          )
        )
      }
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

  it('选中为 null 时首项 tabindex=0，ArrowDown 选中第二项', async () => {
    const m = mountExitPicks(null)
    mounts.push(m)
    await nextTick()

    const options = [...m.root.querySelectorAll<HTMLButtonElement>('[role="option"]')]
    expect(options.map(option => option.tabIndex)).toEqual([0, -1, -1])
    expect(options.every(option => option.getAttribute('aria-selected') === 'false')).toBe(true)

    const listbox = m.root.querySelector('[role="listbox"]')!
    options[0]!.focus()
    listbox.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }))
    await nextTick()

    expect(m.selectedId.value).toBe('b')
    const refreshed = [...m.root.querySelectorAll<HTMLButtonElement>('[role="option"]')]
    expect(refreshed.map(option => option.tabIndex)).toEqual([-1, 0, -1])
    expect(refreshed[1]!.getAttribute('aria-selected')).toBe('true')
  })

  it('选中不在可展示候选内时首项 tabindex=0，ArrowDown 选中第二项', async () => {
    const m = mountExitPicks('not-in-list')
    mounts.push(m)
    await nextTick()

    const options = [...m.root.querySelectorAll<HTMLButtonElement>('[role="option"]')]
    expect(options.map(option => option.tabIndex)).toEqual([0, -1, -1])
    expect(options.every(option => option.getAttribute('aria-selected') === 'false')).toBe(true)

    const listbox = m.root.querySelector('[role="listbox"]')!
    options[0]!.focus()
    listbox.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }))
    await nextTick()

    expect(m.selectedId.value).toBe('b')
    const refreshed = [...m.root.querySelectorAll<HTMLButtonElement>('[role="option"]')]
    expect(refreshed.map(option => option.tabIndex)).toEqual([-1, 0, -1])
    expect(refreshed[1]!.getAttribute('aria-selected')).toBe('true')
  })
})
