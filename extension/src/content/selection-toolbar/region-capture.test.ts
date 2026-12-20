import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { describe, expect, it } from 'vitest'

import {
  getRegionCaptureStyles,
  isRegionRectTooSmall,
  normalizeDragRect,
  REGION_CAPTURE_COMPONENT_CSS
} from '@/content/selection-toolbar/region-capture'

describe('region-capture 取消与几何', () => {
  it('Shadow 样式含 design token 作用域与组件规则', () => {
    const styles = getRegionCaptureStyles()
    expect(styles).toMatch(/:host\(\[data-color-scheme\s*=\s*['"]dark['"]/)
    expect(styles).toContain('var(--overlay-scrim)')
    expect(styles).toContain('var(--surface-inverse)')
    expect(styles).toContain('var(--on-surface-inverse)')
    expect(styles).toContain('var(--border-on-inverse)')
    expect(styles).toContain('.region-capture__hint')
    expect(styles).toContain('.region-capture__frame')
    expect(styles).toContain('.ui-visually-hidden')
    expect(styles).toContain('region-capture__live')
    expect(REGION_CAPTURE_COMPONENT_CSS).not.toContain('clip-path: inset(50%)')
    // 遮罩用全视口 + clip-path 挖洞；禁巨大 box-shadow 洞口方案
    expect(REGION_CAPTURE_COMPONENT_CSS).not.toMatch(/box-shadow:\s*0\s+0\s+0\s+9999px/)
  })

  it('拖拽更新走 clip-path / translate，不每帧改 mask width/height', () => {
    const src = readFileSync(
      resolve(dirname(fileURLToPath(import.meta.url)), 'region-capture.ts'),
      'utf8'
    )
    expect(src).toContain('mask.style.clipPath')
    expect(src).toContain('polygon(evenodd')
    expect(src).toContain('translate3d')
    expect(src).toContain('region-capture__frame')
    expect(src).not.toMatch(/mask\.style\.width\s*=/)
    expect(src).not.toMatch(/mask\.style\.height\s*=/)
    expect(src).not.toMatch(/mask\.style\.boxShadow/)
  })

  it(':host 中 all:initial 必须在 position/pointer-events 之前（否则框选层失效）', () => {
    const hostMatch = REGION_CAPTURE_COMPONENT_CSS.match(/:host\s*\{([^}]+)\}/)
    expect(hostMatch).not.toBeNull()
    const body = hostMatch?.[1] ?? ''
    const allIdx = body.indexOf('all:')
    const posIdx = body.indexOf('position:')
    const peIdx = body.indexOf('pointer-events:')
    expect(allIdx).toBeGreaterThanOrEqual(0)
    expect(posIdx).toBeGreaterThan(allIdx)
    expect(peIdx).toBeGreaterThan(allIdx)
  })

  it('组件 CSS 无硬编码 hex / rgb（走 design token var）', () => {
    expect(REGION_CAPTURE_COMPONENT_CSS).not.toMatch(/#[0-9a-f]{3,8}/i)
    expect(REGION_CAPTURE_COMPONENT_CSS).not.toMatch(/rgba?\(/i)
    expect(REGION_CAPTURE_COMPONENT_CSS).not.toMatch(/hsla?\(/i)
  })

  it('交互实现无散落硬编码色（色值仅在 token CSS）', () => {
    const src = readFileSync(
      resolve(dirname(fileURLToPath(import.meta.url)), 'region-capture.ts'),
      'utf8'
    )
    expect(src).toContain('attachShadow')
    expect(src).toContain('aria-live')
    expect(src).toContain('region_capture_status_started')
    expect(src).toContain('region_capture_status_cancelled')
    expect(src).toContain('region_capture_status_done')
    // 业务 TS 不应再内联 hex / rgba() 裸色
    expect(src).not.toMatch(/#[0-9a-f]{3,8}/i)
    expect(src).not.toMatch(/rgba?\(/i)
  })

  it('宽或高小于 8 CSS px 视为取消', () => {
    expect(isRegionRectTooSmall({ width: 7, height: 20 })).toBe(true)
    expect(isRegionRectTooSmall({ width: 20, height: 7 })).toBe(true)
    expect(isRegionRectTooSmall({ width: 8, height: 8 })).toBe(false)
  })

  it('拖拽起终点规范化为正向矩形', () => {
    expect(normalizeDragRect(100, 50, 40, 80)).toEqual({
      x: 40,
      y: 50,
      width: 60,
      height: 30
    })
  })
})
