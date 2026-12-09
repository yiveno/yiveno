/**
 * AUD-05：article 壳 + 主激活钮与操作/徽标零嵌套。
 * @vitest-environment happy-dom
 */
import { createApp, h, nextTick, type App } from 'vue'
import { afterEach, describe, expect, it } from 'vitest'

import AppVaultItemCard from '@/infrastructure/ui/AppVaultItemCard.vue'

type MountResult = { app: App; root: HTMLElement }

function mountCard(options?: { withActions?: boolean; withBadge?: boolean }): MountResult {
  const root = document.createElement('div')
  document.body.appendChild(root)
  const app = createApp({
    setup() {
      return () =>
        h(
          AppVaultItemCard,
          {
            href: 'https://example.com/x',
            activateAriaLabel: 'Short label'
          },
          {
            title: () => h('p', { class: 'lib-item-title' }, 'Visible title'),
            ...(options?.withBadge
              ? {
                  badge: () =>
                    h(
                      'button',
                      { type: 'button', class: 'lib-item-flag lib-item-flag--button' },
                      'Extracted'
                    )
                }
              : {}),
            ...(options?.withActions
              ? {
                  actions: () =>
                    h(
                      'button',
                      {
                        type: 'button',
                        class: 'app-icon-button',
                        'aria-label': 'Edit note'
                      },
                      '✎'
                    )
                }
              : {})
          }
        )
    }
  })
  app.mount(root)
  return { app, root }
}

describe('AppVaultItemCard AUD-05 解嵌套', () => {
  const mounts: MountResult[] = []

  afterEach(() => {
    for (const m of mounts.splice(0)) {
      m.app.unmount()
      m.root.remove()
    }
  })

  it('外壳为 article；主激活为独立 button，不包裹操作钮', async () => {
    const m = mountCard({ withActions: true, withBadge: true })
    mounts.push(m)
    await nextTick()

    const article = m.root.querySelector('article.app-vault-item-card')
    expect(article).toBeTruthy()

    const activate = m.root.querySelector<HTMLButtonElement>('button.app-vault-item-card__activate')
    expect(activate).toBeTruthy()
    expect(activate?.getAttribute('aria-label')).toBe('Short label')
    // 主激活钮内不得再嵌套 button
    expect(activate?.querySelector('button')).toBeNull()

    const actions = m.root.querySelector('.lib-item-actions')
    const badge = m.root.querySelector('.app-vault-item-card__badge')
    expect(actions).toBeTruthy()
    expect(badge).toBeTruthy()
    // 操作 / 徽标与主激活为同级（同属 body，非 activate 后代）
    expect(activate?.contains(actions!)).toBe(false)
    expect(activate?.contains(badge!)).toBe(false)
    expect(actions?.querySelector('button[aria-label="Edit note"]')).toBeTruthy()
    expect(badge?.querySelector('button')?.textContent).toBe('Extracted')
  })
})
