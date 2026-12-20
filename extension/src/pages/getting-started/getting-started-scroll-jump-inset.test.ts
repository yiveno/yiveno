/**
 * GS sticky footer 与 AppScrollJump inset 避让：同源表达式且 inset 严格更高。
 */
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { describe, expect, it } from 'vitest'

import {
  GETTING_STARTED_FOOTER_HEIGHT_CSS,
  GETTING_STARTED_SCROLL_JUMP_INSET_BOTTOM_CSS
} from '@/pages/getting-started/getting-started-scroll-jump-inset'

const here = dirname(fileURLToPath(import.meta.url))

describe('getting-started-scroll-jump-inset', () => {
  it('inset 表达式在 footer 各项之外多含 --space-sm', () => {
    expect(GETTING_STARTED_FOOTER_HEIGHT_CSS).toBe('calc(var(--space-md) + 40px + var(--space-md))')
    expect(GETTING_STARTED_SCROLL_JUMP_INSET_BOTTOM_CSS).toContain('var(--space-md)')
    expect(GETTING_STARTED_SCROLL_JUMP_INSET_BOTTOM_CSS).toContain('40px')
    expect(GETTING_STARTED_SCROLL_JUMP_INSET_BOTTOM_CSS).toContain('var(--space-sm)')
    expect(GETTING_STARTED_SCROLL_JUMP_INSET_BOTTOM_CSS).toContain('var(--space-2xs)')
    expect(GETTING_STARTED_SCROLL_JUMP_INSET_BOTTOM_CSS.length).toBeGreaterThan(
      GETTING_STARTED_FOOTER_HEIGHT_CSS.length
    )
  })

  it('GettingStarted.vue footer height 字面 = 同源常量；jump 吃 inset 常量', () => {
    const source = readFileSync(join(here, 'GettingStarted.vue'), 'utf8')
    expect(source).toContain(`height: ${GETTING_STARTED_FOOTER_HEIGHT_CSS}`)
    expect(source).toContain('GETTING_STARTED_SCROLL_JUMP_INSET_BOTTOM_CSS')
    expect(source).toMatch(/:inset-bottom="GETTING_STARTED_SCROLL_JUMP_INSET_BOTTOM_CSS"/)
  })
})
