/**
 * aria-hidden / inert 切换表面枚举：凡隐藏时后代可能持焦的，源码须调 releaseFocusFromSubtree。
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

import { describe, expect, it } from 'vitest'

const root = resolve(import.meta.dirname, '../..')

/** 动态切换 aria-hidden/inert 且可能含可聚焦后代 → 必须接线 releaseFocusFromSubtree。 */
const TOGGLE_SURFACES: ReadonlyArray<{
  id: string
  path: string
  /** 证明该面存在切换（aria-hidden / inert） */
  mustContain: RegExp
}> = [
  {
    id: 'vault-toolbar-search',
    path: 'src/pages/vault/Vault.vue',
    mustContain: /vaultToolbarSearchA11y\.inputAriaHidden|inputInert/
  },
  {
    id: 'recall-composer-listening',
    path: 'src/pages/sidepanel/components/RecallComposer.vue',
    mustContain: /:aria-hidden="isListening \? undefined : 'true'"/
  },
  {
    // ColdStartGate 已迁 dialog；ScrollJump 不可滚时 inert 替手写 outside-inert
    id: 'app-scroll-jump-inert',
    path: 'src/ui/AppScrollJump.vue',
    mustContain: /:inert="jumpInert/
  },
  {
    id: 'detail-heading-scale-inert',
    path: 'src/pages/detail/heading-scale/DetailHeadingScaleNav.vue',
    mustContain: /:inert="navInert/
  }
]

describe('a11y-hidden-focus · 切换表面枚举', () => {
  it('枚举面均 import/调用 releaseFocusFromSubtree', () => {
    for (const surface of TOGGLE_SURFACES) {
      const source = readFileSync(resolve(root, surface.path), 'utf8')
      expect(source, surface.id).toMatch(surface.mustContain)
      expect(source, `${surface.id} 须接线 releaseFocusFromSubtree`).toContain(
        'releaseFocusFromSubtree'
      )
    }
  })
})
