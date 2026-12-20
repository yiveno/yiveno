/**
 * 滚动胶囊竖排几何：design-tokens 一处定义；组件消费 token / path，禁横排旧尺寸。
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

import {
  SCROLL_JUMP_CAPSULE_HEIGHT_PX,
  SCROLL_JUMP_CAPSULE_WIDTH_PX,
  SCROLL_JUMP_RING_PATH_D,
  SCROLL_JUMP_RING_VIEWBOX,
  SCROLL_JUMP_SEG_PX,
  SCROLL_JUMP_SHELL_HEIGHT_PX,
  SCROLL_JUMP_SHELL_WIDTH_PX
} from '@yiveno/design-tokens/scroll-jump-geometry'

const vuePath = resolve(import.meta.dirname, 'AppScrollJump.vue')
const cssPath = resolve(import.meta.dirname, '../../../packages/design-tokens/css/scroll-jump.css')

describe('scroll-jump 竖排几何契约', () => {
  it('竖排数值：宽=40、高=81、shell=50.5×91.5', () => {
    expect(SCROLL_JUMP_SEG_PX).toBe(40)
    expect(SCROLL_JUMP_CAPSULE_WIDTH_PX).toBe(40)
    expect(SCROLL_JUMP_CAPSULE_HEIGHT_PX).toBe(81)
    expect(SCROLL_JUMP_SHELL_WIDTH_PX).toBe(50.5)
    expect(SCROLL_JUMP_SHELL_HEIGHT_PX).toBe(91.5)
    expect(SCROLL_JUMP_RING_VIEWBOX).toBe('0 0 50.5 91.5')
    expect(SCROLL_JUMP_RING_PATH_D.startsWith('M 25.25 1.25')).toBe(true)
  })

  it('AppScrollJump：挂共享 .scroll-jump；禁横排 73×40 / 旧 viewBox', () => {
    const vue = readFileSync(vuePath, 'utf8')
    expect(vue).toMatch(/class="scroll-jump app-scroll-jump"/)
    expect(vue).toMatch(/scroll-jump__capsule/)
    expect(vue).toMatch(/SCROLL_JUMP_RING_PATH_D/)
    expect(vue).toMatch(/SCROLL_JUMP_RING_VIEWBOX/)
    expect(vue).not.toMatch(/viewBox="0 0 83\.5 50\.5"/)
    expect(vue).not.toMatch(/width:\s*73px/)
    expect(vue).not.toMatch(/height:\s*40px/)
  })

  it('scroll-jump.css 导出竖排 token + 共享胶囊样式', () => {
    const css = readFileSync(cssPath, 'utf8')
    expect(css).toMatch(/--scroll-jump-seg:\s*40px/)
    expect(css).toMatch(/--scroll-jump-capsule-height:\s*calc/)
    expect(css).toMatch(/--scroll-jump-shell-width:\s*calc/)
    expect(css).toMatch(/flex-direction:\s*column/)
    expect(css).toMatch(/\.scroll-jump__capsule/)
    expect(css).toMatch(/\.scroll-jump__seg/)
  })
})
