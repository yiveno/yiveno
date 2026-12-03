/**
 * AppAnimatedNumber：终值到达、reduced-motion 直切、卸载取消 rAF。
 */
import { createApp, h, nextTick, reactive, type App } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import AppAnimatedNumber from '@/infrastructure/ui/AppAnimatedNumber.vue'
import {
  ANIMATED_NUMBER_DURATION_MS,
  easeOutCubic,
  interpolateAnimatedNumber,
  splitI18nAroundSubstitution
} from '@/infrastructure/ui/app-animated-number'

type MountState = { value: number }
type MountResult = { app: App; root: HTMLElement; state: MountState }

describe('app-animated-number 纯函数', () => {
  it('ease-out 边界与中点', () => {
    expect(easeOutCubic(0)).toBe(0)
    expect(easeOutCubic(1)).toBe(1)
    expect(easeOutCubic(0.5)).toBeGreaterThan(0.5)
  })

  it('插值起止为整数终值', () => {
    expect(interpolateAnimatedNumber(10, 20, 0)).toBe(10)
    expect(interpolateAnimatedNumber(10, 20, 1)).toBe(20)
    expect(interpolateAnimatedNumber(10, 10, 0.3)).toBe(10)
  })

  it('i18n 哨兵拆分前后缀', () => {
    expect(splitI18nAroundSubstitution('共 \0 项', '\0')).toEqual({
      prefix: '共 ',
      suffix: ' 项'
    })
    expect(splitI18nAroundSubstitution('\0 saved', '\0')).toEqual({
      prefix: '',
      suffix: ' saved'
    })
  })
})

describe('AppAnimatedNumber', () => {
  const mounts: MountResult[] = []
  let rafQueue: FrameRequestCallback[] = []
  let nextRafId = 1
  let cancelSpy: ReturnType<typeof vi.fn>
  let reducedMotion = false

  function mountNumber(initial: number): MountResult {
    const state = reactive<MountState>({ value: initial })
    const root = document.createElement('div')
    document.body.appendChild(root)
    const app = createApp({
      setup() {
        return () => h(AppAnimatedNumber, { value: state.value })
      }
    })
    app.mount(root)
    const result = { app, root, state }
    mounts.push(result)
    return result
  }

  function textOf(root: HTMLElement): string {
    return root.querySelector('.app-animated-number')?.textContent?.trim() ?? ''
  }

  /** 推进一帧；返回是否还有挂起的 rAF。 */
  function flushOneFrame(now: number): boolean {
    const cbs = rafQueue.splice(0)
    for (const cb of cbs) {
      cb(now)
    }
    return rafQueue.length > 0
  }

  function flushUntilIdle(startNow: number): void {
    let now = startNow
    let guard = 0
    while (rafQueue.length > 0 && guard < 40) {
      now += ANIMATED_NUMBER_DURATION_MS / 5
      flushOneFrame(now)
      guard += 1
    }
  }

  beforeEach(() => {
    rafQueue = []
    nextRafId = 1
    reducedMotion = false
    cancelSpy = vi.fn((id: number) => {
      void id
      rafQueue = []
    })
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
      rafQueue.push(cb)
      const id = nextRafId
      nextRafId += 1
      return id
    })
    vi.stubGlobal('cancelAnimationFrame', cancelSpy)
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: query.includes('prefers-reduced-motion') ? reducedMotion : false,
      media: query,
      onchange: null,
      addListener: () => undefined,
      removeListener: () => undefined,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
      dispatchEvent: () => false
    }))
    const frozenNow = 1_000
    vi.spyOn(performance, 'now').mockImplementation(() => frozenNow)
  })

  afterEach(() => {
    for (const m of mounts.splice(0)) {
      m.app.unmount()
      m.root.remove()
    }
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })

  it('首次挂载直接显示终值，不入队 rAF', async () => {
    const m = mountNumber(42)
    await nextTick()
    expect(textOf(m.root)).toBe('42')
    expect(rafQueue).toHaveLength(0)
  })

  it('值变化后滚动至终值', async () => {
    const m = mountNumber(10)
    await nextTick()
    expect(textOf(m.root)).toBe('10')

    m.state.value = 20
    await nextTick()
    expect(rafQueue.length).toBeGreaterThan(0)

    // 首帧：elapsed≈0 → 仍接近起点
    flushOneFrame(1_000)
    await nextTick()
    expect(Number(textOf(m.root))).toBeGreaterThanOrEqual(10)

    flushUntilIdle(1_000)
    await nextTick()
    expect(textOf(m.root)).toBe('20')
    expect(rafQueue).toHaveLength(0)
  })

  it('prefers-reduced-motion 时直接切换到终值', async () => {
    reducedMotion = true
    const m = mountNumber(5)
    await nextTick()
    m.state.value = 99
    await nextTick()
    expect(textOf(m.root)).toBe('99')
    expect(rafQueue).toHaveLength(0)
  })

  it('卸载时取消未完成的 rAF', async () => {
    const m = mountNumber(1)
    await nextTick()
    m.state.value = 100
    await nextTick()
    expect(rafQueue.length).toBeGreaterThan(0)

    cancelSpy.mockClear()
    m.app.unmount()
    m.root.remove()
    mounts.splice(mounts.indexOf(m), 1)

    expect(cancelSpy).toHaveBeenCalled()
    expect(rafQueue).toHaveLength(0)
  })
})
