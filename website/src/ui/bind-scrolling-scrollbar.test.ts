/**
 * 官网滚动条绑定：与 design-tokens 权威同契约（源码 + 重导出）。
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const bindPath = resolve(import.meta.dirname, 'bind-scrolling-scrollbar.ts')
const sharedPath = resolve(
  import.meta.dirname,
  '../../../packages/design-tokens/js/bind-scrolling-scrollbar.ts'
)
const jumpPath = resolve(import.meta.dirname, '../components/WebsiteScrollJump.vue')

describe('website scrolling scrollbar 契约', () => {
  it('官网重导出 design-tokens 权威；参数同档', () => {
    const wrap = readFileSync(bindPath, 'utf8')
    const shared = readFileSync(sharedPath, 'utf8')
    const pkg = JSON.parse(
      readFileSync(
        resolve(import.meta.dirname, '../../../packages/design-tokens/package.json'),
        'utf8'
      )
    ) as { exports: Record<string, unknown> }
    expect(wrap).toMatch(/@yiveno\/design-tokens\/bind-scrolling-scrollbar/)
    expect(pkg.exports['./bind-scrolling-scrollbar']).toBeTruthy()
    expect(shared).toMatch(/SCROLLING_SCROLLBAR_CLASS\s*=\s*'is-scrolling'/)
    expect(shared).toMatch(/SCROLLING_SCROLLBAR_HIDE_MS\s*=\s*2200/)
    expect(shared).toMatch(/SCROLLING_SCROLLBAR_FADE_MS\s*=\s*700/)
    expect(shared).toMatch(/SCROLLING_SCROLLBAR_FADE_STEPS\s*=\s*16/)
    expect(shared).toMatch(/SCROLLING_SCROLLBAR_PROXIMITY_PX\s*=\s*24/)
    expect(shared).toMatch(/SCROLLING_SCROLLBAR_FADING_CLASS/)
    expect(shared).toMatch(/enterFading|fading/)
    expect(shared).toMatch(/addEventListener\('scroll',\s*onScroll,\s*scrollListenerOpts\)/)
    expect(shared).toMatch(/pointermove/)
    expect(shared).toMatch(/findProximityScrollContainer/)
    expect(shared).toMatch(/resolveScrollTarget|scrollingElement/)
  })

  it('WebsiteScrollJump 挂载时绑定、卸载时解绑', () => {
    const vue = readFileSync(jumpPath, 'utf8')
    expect(vue).toMatch(/bindScrollingScrollbarIndicator/)
    expect(vue).toMatch(
      /unbindScrollingScrollbar\s*=\s*bindScrollingScrollbarIndicator\(document\)/
    )
    expect(vue).toMatch(/unbindScrollingScrollbar\?\.\(\)/)
  })
})
