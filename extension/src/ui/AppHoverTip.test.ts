/**
 * AppHoverTip：触发器 interestfor 直绑；气泡 popover=hint。
 * @vitest-environment happy-dom
 */
import { createApp, h, nextTick, type App } from 'vue'
import { afterEach, describe, expect, it } from 'vitest'

import AppHoverTip from '@/ui/AppHoverTip.vue'

type MountResult = { app: App; root: HTMLElement }

function mountTip(): MountResult {
  const root = document.createElement('div')
  document.body.appendChild(root)
  const app = createApp({
    setup() {
      return () =>
        h(
          AppHoverTip,
          { title: 'Tip title', hint: 'More' },
          {
            default: (slotProps: { interestFor?: string }) =>
              h(
                'button',
                {
                  type: 'button',
                  ...(slotProps.interestFor ? { interestfor: slotProps.interestFor } : {})
                },
                'Trigger'
              )
          }
        )
    }
  })
  app.mount(root)
  return { app, root }
}

describe('AppHoverTip interestfor / popover=hint', () => {
  const mounts: MountResult[] = []

  afterEach(() => {
    for (const m of mounts.splice(0)) {
      m.app.unmount()
      m.root.remove()
    }
  })

  it('触发器 interestfor 直绑气泡 id；气泡 popover=hint', async () => {
    const m = mountTip()
    mounts.push(m)
    await nextTick()
    const trigger = m.root.querySelector<HTMLButtonElement>('button')
    const bubble = m.root.querySelector<HTMLElement>('.app-hover-tip__bubble')
    expect(trigger).toBeTruthy()
    expect(bubble).toBeTruthy()
    expect(bubble!.getAttribute('popover')).toBe('hint')
    expect(bubble!.id.length).toBeGreaterThan(0)
    expect(trigger!.getAttribute('interestfor')).toBe(bubble!.id)
  })
})
