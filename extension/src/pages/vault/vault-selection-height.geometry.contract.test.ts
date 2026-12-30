/**
 * 重点本选中几何契约：选中前后卡片高度恒定；虚拟列表实测只喂 spacer，
 * Highlight DOM 内容定高（不钉内联 height），断滚动爆闪反馈环。
 * @vitest-environment happy-dom
 */
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { createApp, h, nextTick, type App } from 'vue'
import { afterEach, describe, expect, it, vi } from 'vitest'

import AppVaultItemCard from '@/ui/AppVaultItemCard.vue'

const here = dirname(fileURLToPath(import.meta.url))
const uiDir = join(here, '../../ui')

vi.mock('@/infrastructure/i18n/t', () => ({
  t: (key: string) => key
}))

type MountResult = { app: App; root: HTMLElement }

function readList(): string {
  return readFileSync(join(here, 'ExcerptVaultList.vue'), 'utf8')
}

function readCard(): string {
  return readFileSync(join(uiDir, 'AppVaultItemCard.vue'), 'utf8')
}

function readCore(): string {
  return readFileSync(join(here, '../../core/memory/vault-excerpt-virtual-list.ts'), 'utf8')
}

describe('选中高度几何 · 源码契约', () => {
  it('选中只叠画：保留外阴影 + inset，不改 border-width', () => {
    const card = readCard()
    expect(card).toMatch(
      /\.app-vault-item-card--highlight-quote\.app-vault-item-card--selected[\s\S]*?box-shadow:\s*var\(--shadow-card-xs-soft\),\s*inset 0 0 0 1px/
    )
    expect(card).toMatch(/选中态只换边框色 \/ 底色 \/ 内描边/)
    expect(card).not.toMatch(
      /\.app-vault-item-card--highlight-quote\.app-vault-item-card--selected[\s\S]*?box-shadow:\s*inset 0 0 0 1px var\(--asset-highlight-selected-border\);/
    )
  })

  it('虚拟列表：Highlight 内容定高不钉内联高 + 拒估高回落 + memo 不跟全局 selection revision + overflow-anchor none', () => {
    const list = readList()
    const core = readCore()
    expect(core).toMatch(/shouldAcceptExcerptMeasuredStride/)
    expect(core).toMatch(/excerptVaultRowContentFingerprint/)
    expect(list).toMatch(/shouldAcceptExcerptMeasuredStride/)
    expect(list).toMatch(/excerptVaultRowContentFingerprint/)
    expect(list).toMatch(/measuredRowStrides/)
    // Highlight 行不写内联固定 height（实测只喂 spacer）；仅书签钉 stride
    expect(list).toMatch(
      /function excerptRowStyle[\s\S]*?if\s*\(row\.kind === 'bookmark'\)\s*\{[\s\S]*?height:[\s\S]*?return \{\}/
    )
    expect(list).not.toMatch(/height: `\$\{measured\}px`/)
    expect(list).toMatch(/overflow-anchor:\s*none/)
    expect(list).toMatch(/isDetailExportSelected\(row\.id\)/)
    expect(list).not.toMatch(/props\.detailExportSelectionRevision/)
  })
})

describe('选中高度几何 · 运行时恒等', () => {
  const mounts: MountResult[] = []

  afterEach(() => {
    for (const m of mounts.splice(0)) {
      m.app.unmount()
      m.root.remove()
    }
  })

  function mountCard(selected: boolean): MountResult {
    const root = document.createElement('div')
    document.body.appendChild(root)
    const app = createApp({
      setup() {
        return () =>
          h(
            AppVaultItemCard,
            {
              href: 'chrome-extension://test/detail.html?id=1',
              activateAriaLabel: 'row',
              detailExportActive: true,
              detailExportSelected: selected,
              itemKind: 'text_excerpt'
            },
            {
              title: () =>
                h('div', { class: 'type-card-highlight-quote' }, [
                  h(
                    'p',
                    { class: 'type-card-highlight-quote__body' },
                    'Excerpt body for height lock'
                  )
                ])
            }
          )
      }
    })
    app.mount(root)
    return { app, root }
  }

  it('选中前后卡片 getBoundingClientRect 高度恒等', async () => {
    const idle = mountCard(false)
    mounts.push(idle)
    await nextTick()
    const idleBody = idle.root.querySelector('.app-vault-item-card__body') as HTMLElement
    expect(idleBody).toBeTruthy()
    const heightBefore = idleBody.getBoundingClientRect().height

    const selected = mountCard(true)
    mounts.push(selected)
    await nextTick()
    const selectedBody = selected.root.querySelector('.app-vault-item-card__body') as HTMLElement
    expect(selectedBody).toBeTruthy()
    expect(selectedBody.getBoundingClientRect().height).toBe(heightBefore)

    const idleCard = idle.root.querySelector('.app-vault-item-card') as HTMLElement
    const selectedCard = selected.root.querySelector('.app-vault-item-card') as HTMLElement
    expect(selectedCard.getBoundingClientRect().height).toBe(
      idleCard.getBoundingClientRect().height
    )
  })
})
