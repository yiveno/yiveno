/**
 * 官网 scroll-jump 纯逻辑：与 extension app-scroll-jump 镜像（可滚即显 / 贴边禁用）。
 * 官网 vitest 默认无 DOM；几何读写 / scrollTo 由 extension 组件测覆盖。
 */
import { describe, expect, it } from 'vitest'

import {
  SCROLL_JUMP_EDGE_THRESHOLD_PX,
  resolveScrollJumpMetrics,
  resolveScrollProgress,
  resolveScrollProgressDashLength
} from './scroll-jump'

describe('website scroll-jump', () => {
  it('不可滚：canScroll=false 且不显示', () => {
    expect(
      resolveScrollJumpMetrics({
        scrollTop: 0,
        clientHeight: 400,
        scrollHeight: 400,
        maxScrollTop: 0
      })
    ).toEqual({
      canScroll: false,
      visible: false,
      topDisabled: true,
      bottomDisabled: true
    })
  })

  it('总高约两屏中段：可滚即 visible', () => {
    expect(
      resolveScrollJumpMetrics({
        scrollTop: 200,
        clientHeight: 400,
        scrollHeight: 800,
        maxScrollTop: 400
      })
    ).toEqual({
      canScroll: true,
      visible: true,
      topDisabled: false,
      bottomDisabled: false
    })
  })

  it('可滚且在顶部：置顶段禁用', () => {
    expect(
      resolveScrollJumpMetrics({
        scrollTop: 0,
        clientHeight: 200,
        scrollHeight: 1000,
        maxScrollTop: 800
      })
    ).toEqual({
      canScroll: true,
      visible: true,
      topDisabled: true,
      bottomDisabled: false
    })
  })

  it('可滚且贴底：置底段禁用', () => {
    expect(
      resolveScrollJumpMetrics(
        {
          scrollTop: 800,
          clientHeight: 200,
          scrollHeight: 1000,
          maxScrollTop: 800
        },
        SCROLL_JUMP_EDGE_THRESHOLD_PX
      )
    ).toEqual({
      canScroll: true,
      visible: true,
      topDisabled: false,
      bottomDisabled: true
    })
  })

  it('resolveScrollProgress 顶中底；小偏移归零、贴底满格', () => {
    expect(
      resolveScrollProgress({
        scrollTop: 0,
        clientHeight: 200,
        scrollHeight: 1000,
        maxScrollTop: 800
      })
    ).toBe(0)
    expect(
      resolveScrollProgress({
        scrollTop: 8,
        clientHeight: 400,
        scrollHeight: 520,
        maxScrollTop: 120
      })
    ).toBe(0)
    expect(
      resolveScrollProgress({
        scrollTop: 400,
        clientHeight: 200,
        scrollHeight: 1000,
        maxScrollTop: 800
      })
    ).toBe(0.5)
    expect(
      resolveScrollProgress({
        scrollTop: 720,
        clientHeight: 200,
        scrollHeight: 1000,
        maxScrollTop: 800
      })
    ).toBe(1)
    expect(
      resolveScrollProgress({
        scrollTop: 800,
        clientHeight: 200,
        scrollHeight: 1000,
        maxScrollTop: 800
      })
    ).toBe(1)
  })

  it('环 dash 长度 = progress × pathLength；0 表示不挂载弧', () => {
    expect(resolveScrollProgressDashLength(0)).toBe(0)
    expect(resolveScrollProgressDashLength(0.5)).toBe(50)
    expect(resolveScrollProgressDashLength(1)).toBe(100)
  })
})
