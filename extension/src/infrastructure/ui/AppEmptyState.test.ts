/**
 * AppEmptyState：标题 / 描述 / 图标 / action 插槽渲染。
 */
import { createApp, h, type App } from 'vue'
import { afterEach, describe, expect, it } from 'vitest'

import AppEmptyState from '@/infrastructure/ui/AppEmptyState.vue'

describe('AppEmptyState', () => {
  const mounts: App[] = []

  afterEach(() => {
    for (const app of mounts.splice(0)) {
      app.unmount()
    }
    document.body.replaceChildren()
  })

  function mountEmpty(props: {
    title: string
    description?: string
    icon?: 'inbox' | 'search_x'
    role?: string
    withAction?: boolean
  }): HTMLElement {
    const root = document.createElement('div')
    document.body.appendChild(root)
    const app = createApp({
      setup() {
        return () =>
          h(
            AppEmptyState,
            {
              title: props.title,
              ...(props.description !== undefined ? { description: props.description } : {}),
              ...(props.icon !== undefined ? { icon: props.icon } : {}),
              ...(props.role !== undefined ? { role: props.role } : {})
            },
            props.withAction
              ? {
                  action: () => h('button', { type: 'button' }, 'Retry')
                }
              : undefined
          )
      }
    })
    app.mount(root)
    mounts.push(app)
    return root
  }

  it('渲染标题与默认 status role', () => {
    const root = mountEmpty({ title: 'Nothing here' })
    const host = root.querySelector('.app-empty-state')
    expect(host?.getAttribute('role')).toBe('status')
    expect(root.querySelector('.app-empty-state-title')?.textContent).toBe('Nothing here')
  })

  it('有描述时渲染描述；无描述时不挂描述节点', () => {
    const withDesc = mountEmpty({ title: 'Empty', description: 'Try saving something' })
    expect(withDesc.querySelector('.app-empty-state-description')?.textContent).toBe(
      'Try saving something'
    )

    const noDesc = mountEmpty({ title: 'Empty only' })
    expect(noDesc.querySelector('.app-empty-state-description')).toBeNull()
  })

  it('默认 inbox 图标；可改 search_x', () => {
    const inbox = mountEmpty({ title: 'Vault empty' })
    expect(inbox.querySelector('.app-empty-state-icon-well svg')).toBeTruthy()

    const search = mountEmpty({ title: 'No hits', icon: 'search_x' })
    expect(search.querySelector('.app-empty-state-icon-well svg')).toBeTruthy()
  })

  it('action 插槽有内容时渲染操作区', () => {
    const withAction = mountEmpty({ title: 'Failed', withAction: true })
    expect(withAction.querySelector('.app-empty-state-action button')?.textContent).toBe('Retry')

    const without = mountEmpty({ title: 'Plain' })
    expect(without.querySelector('.app-empty-state-action')).toBeNull()
  })

  it('可覆盖 role', () => {
    const root = mountEmpty({ title: 'Alert empty', role: 'alert' })
    expect(root.querySelector('.app-empty-state')?.getAttribute('role')).toBe('alert')
  })
})
