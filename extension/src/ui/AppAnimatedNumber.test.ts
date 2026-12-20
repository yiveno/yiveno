/**
 * AppAnimatedNumber：CSS 变量终值、首挂不开过渡类、i18n 拆分。
 */
import { createApp, h, nextTick, reactive, type App } from 'vue'
import { afterEach, describe, expect, it } from 'vitest'

import AppAnimatedNumber from '@/ui/AppAnimatedNumber.vue'
import {
  ANIMATED_NUMBER_DURATION_MS,
  easeOutCubic,
  interpolateAnimatedNumber,
  splitI18nAroundSubstitution
} from '@/ui/app-animated-number'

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

  it('时长常量与 CSS 契约对齐', () => {
    expect(ANIMATED_NUMBER_DURATION_MS).toBe(300)
  })
})

describe('AppAnimatedNumber', () => {
  const mounts: MountResult[] = []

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

  function elOf(root: HTMLElement): HTMLElement {
    const el = root.querySelector<HTMLElement>('.app-animated-number')
    if (!el) {
      throw new Error('missing .app-animated-number')
    }
    return el
  }

  afterEach(() => {
    for (const m of mounts.splice(0)) {
      m.app.unmount()
      m.root.remove()
    }
  })

  it('首次挂载直接写终值 CSS 变量；首帧无 --animate', async () => {
    const m = mountNumber(42)
    await nextTick()
    const el = elOf(m.root)
    expect(el.style.getPropertyValue('--app-animated-number').trim()).toBe('42')
    expect(el.getAttribute('aria-hidden')).toBe('true')
    // onMounted+nextTick 后才开过渡
    expect(el.classList.contains('app-animated-number--animate')).toBe(false)
    await nextTick()
    expect(el.classList.contains('app-animated-number--animate')).toBe(true)
  })

  it('值变化时更新 CSS 变量（动画由 CSS transition 承担）', async () => {
    const m = mountNumber(10)
    await nextTick()
    await nextTick()
    expect(elOf(m.root).style.getPropertyValue('--app-animated-number').trim()).toBe('10')

    m.state.value = 20
    await nextTick()
    expect(elOf(m.root).style.getPropertyValue('--app-animated-number').trim()).toBe('20')
    expect(elOf(m.root).classList.contains('app-animated-number--animate')).toBe(true)
  })
})
