/**
 * 官网 WebsiteScrollJump：一律 fixed；无 absolute 分支。
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const vuePath = resolve(import.meta.dirname, 'WebsiteScrollJump.vue')

describe('WebsiteScrollJump fixed 定位契约', () => {
  it('hostStyle 硬编码 position:fixed；无 position prop', () => {
    const vue = readFileSync(vuePath, 'utf8')
    expect(vue).toMatch(/position:\s*'fixed'/)
    expect(vue).not.toMatch(/position\?:\s*'fixed'\s*\|\s*'absolute'/)
    expect(vue).not.toMatch(/position:\s*props\.position/)
    expect(vue).toMatch(/insetRight:\s*'var\(--space-md\)'/)
  })

  it('progress=0 不挂载进度弧（防 round linecap 端帽圆点）', () => {
    const vue = readFileSync(vuePath, 'utf8')
    expect(vue).toMatch(/v-if="ringDashLength\s*>\s*0"/)
    expect(vue).toMatch(/website-scroll-jump-ring-progress/)
  })

  it('竖排：共享 .scroll-jump + geometry；禁横排旧 viewBox', () => {
    const vue = readFileSync(vuePath, 'utf8')
    expect(vue).toMatch(/class="scroll-jump website-scroll-jump"/)
    expect(vue).toMatch(/scroll-jump__capsule/)
    expect(vue).toMatch(/@yiveno\/design-tokens\/scroll-jump-geometry/)
    expect(vue).toMatch(/SCROLL_JUMP_RING_PATH_D/)
    expect(vue).not.toMatch(/viewBox="0 0 83\.5 50\.5"/)
    expect(vue).not.toMatch(/width:\s*73px/)
  })

  it('观察面：无 MutationObserver；scroll/resize 经单帧 rAF 合并', () => {
    const vue = readFileSync(vuePath, 'utf8')
    expect(vue).not.toMatch(/\bMutationObserver\b/)
    expect(vue).toMatch(/function scheduleSyncMetrics/)
    expect(vue).toMatch(
      /requestAnimationFrame\(\(\)\s*=>\s*\{\s*metricsRafId = 0\s*syncMetrics\(\)/
    )
    expect(vue).toMatch(/addEventListener\('scroll',\s*scheduleSyncMetrics/)
    expect(vue).toMatch(/addEventListener\('resize',\s*scheduleSyncMetrics/)
  })
})
