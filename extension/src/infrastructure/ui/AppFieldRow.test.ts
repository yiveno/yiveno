/**
 * AppFieldRow：默认行渲染、导航型点击、danger tone。
 */
import { createApp, h, nextTick, type App } from 'vue'
import { afterEach, describe, expect, it, vi } from 'vitest'

import AppFieldRow from '@/infrastructure/ui/AppFieldRow.vue'

type MountResult = {
  app: App
  root: HTMLElement
}

function mountRow(options: {
  label?: string
  hint?: string
  infoTip?: string
  infoTipAriaLabel?: string
  variant?: 'default' | 'nav'
  tone?: 'default' | 'danger'
  valueText?: string
  onClick?: (event: MouseEvent) => void
}): MountResult {
  const root = document.createElement('div')
  document.body.appendChild(root)
  const props: {
    label: string
    hint?: string
    infoTip?: string
    infoTipAriaLabel?: string
    variant: 'default' | 'nav'
    tone: 'default' | 'danger'
    ariaLabel?: string
    onClick?: (event: MouseEvent) => void
  } = {
    label: options.label ?? 'Title',
    variant: options.variant ?? 'default',
    tone: options.tone ?? 'default'
  }
  if (options.hint !== undefined) {
    props.hint = options.hint
  }
  if (options.infoTip !== undefined) {
    props.infoTip = options.infoTip
  }
  if (options.infoTipAriaLabel !== undefined) {
    props.infoTipAriaLabel = options.infoTipAriaLabel
  }
  if (options.variant === 'nav') {
    props.ariaLabel = options.label ?? 'Title'
  }
  if (options.onClick) {
    props.onClick = options.onClick
  }
  const app = createApp({
    setup() {
      return () =>
        h(
          AppFieldRow,
          props,
          options.valueText !== undefined ? { value: () => options.valueText } : undefined
        )
    }
  })
  app.mount(root)
  return { app, root }
}

describe('AppFieldRow 行为', () => {
  const mounts: MountResult[] = []

  afterEach(() => {
    for (const m of mounts.splice(0)) {
      m.app.unmount()
      m.root.remove()
    }
  })

  it('默认行渲染 label / hint / value，并带 settings-field-row 类', async () => {
    const m = mountRow({ label: 'Plan', hint: 'Current plan', valueText: 'Pro' })
    mounts.push(m)
    await nextTick()
    const row = m.root.querySelector('.settings-field-row')
    expect(row).toBeTruthy()
    expect(row!.tagName).toBe('DIV')
    expect(m.root.querySelector('.settings-field-row__label')!.textContent).toContain('Plan')
    expect(m.root.querySelector('.settings-field-row__hint')!.textContent).toContain('Current plan')
    expect(m.root.querySelector('.settings-field-row__value')!.textContent).toContain('Pro')
  })

  it('nav 变体为 button，点击 emit click', async () => {
    const onClick = vi.fn<(event: MouseEvent) => void>()
    const m = mountRow({ label: 'Quota', variant: 'nav', onClick })
    mounts.push(m)
    await nextTick()
    const btn = m.root.querySelector('button.settings-field-row--nav-row') as HTMLButtonElement
    expect(btn).toBeTruthy()
    btn.click()
    await nextTick()
    expect(onClick).toHaveBeenCalledTimes(1)
  })

  it('nav 可带右侧 value，与 chevron 同在 trail；点左侧 copy 仍触发 click', async () => {
    const onClick = vi.fn<(event: MouseEvent) => void>()
    const m = mountRow({
      label: '套餐',
      hint: '查看套餐与用量',
      variant: 'nav',
      valueText: 'Free',
      onClick
    })
    mounts.push(m)
    await nextTick()
    const btn = m.root.querySelector('button.settings-field-row--nav-row') as HTMLButtonElement
    expect(btn.querySelector('.settings-field-row__trail')).toBeTruthy()
    expect(btn.querySelector('.settings-field-row__value')!.textContent).toContain('Free')
    expect(btn.querySelector('.app-icon, svg')).toBeTruthy()
    const copy = btn.querySelector('.settings-field-row__copy') as HTMLElement
    copy.click()
    await nextTick()
    expect(onClick).toHaveBeenCalledTimes(1)
  })

  it('danger tone 带 settings-field-row--danger', async () => {
    const m = mountRow({ label: 'Delete', tone: 'danger', valueText: 'Go' })
    mounts.push(m)
    await nextTick()
    expect(m.root.querySelector('.settings-field-row--danger')).toBeTruthy()
  })

  it('infoTip 在 label 后挂 AppInfoTip，hint 仍可见', async () => {
    const m = mountRow({
      label: 'Follow bookmarks',
      hint: 'Local only, never uploaded.',
      infoTip: 'When on, import then follow. When off, keep imported.',
      infoTipAriaLabel: 'More information'
    })
    mounts.push(m)
    await nextTick()
    expect(m.root.querySelector('.settings-field-row__hint')!.textContent).toContain('Local only')
    const tip = m.root.querySelector('.app-info-tip__trigger') as HTMLButtonElement
    expect(tip).toBeTruthy()
    expect(tip.getAttribute('aria-label')).toBe('More information')
  })
})
