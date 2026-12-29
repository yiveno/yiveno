/**
 * AppMicroConfirm + useMicroConfirm 行为与反双轨契约测试：
 * - 成功 1.2s / 失败 1.5s；连点重置不叠加；
 * - 散花 12 粒（Reduced Motion 关闭只留对勾；失败禁散花）；
 * - aria-live="polite" 播报且连点同文案防吞；
 * - 动画总开关不关微确认；
 * - 接入点已删除旧成功 Toast，不留双轨。
 */
import { createApp, h, nextTick, ref, type App } from 'vue'
import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import {
  MICRO_CONFIRM_CONFETTI_COUNT,
  MICRO_CONFIRM_ERROR_HOLD_MS,
  MICRO_CONFIRM_SUCCESS_HOLD_MS
} from '@/core/feedback/micro-confirm'
import AppMicroConfirm from '@/ui/AppMicroConfirm.vue'
import {
  resetMicroConfirmForTests,
  triggerMicroConfirm,
  useMicroConfirm
} from '@/ui/use-micro-confirm'

const EXTENSION_SRC = resolve(import.meta.dirname, '..')

function mockMatchMedia(reduced: boolean): void {
  vi.stubGlobal(
    'matchMedia',
    vi.fn((query: string) => ({
      matches: query.includes('prefers-reduced-motion') ? reduced : false,
      media: query,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn()
    }))
  )
}

function mockStageRect(el: HTMLElement): void {
  vi.spyOn(el, 'getBoundingClientRect').mockReturnValue({
    x: 100,
    y: 100,
    left: 100,
    top: 100,
    right: 118,
    bottom: 118,
    width: 18,
    height: 18,
    toJSON: () => ({})
  })
}

describe('AppMicroConfirm + useMicroConfirm 交互契约', () => {
  const apps: Array<{ app: App; root: HTMLElement }> = []

  beforeEach(() => {
    vi.useFakeTimers()
    mockMatchMedia(false)
    vi.stubGlobal(
      'requestAnimationFrame',
      vi.fn((cb: FrameRequestCallback) => {
        return Number(setTimeout(() => cb(Date.now()), 16))
      })
    )
    vi.stubGlobal(
      'cancelAnimationFrame',
      vi.fn((id: number) => {
        clearTimeout(id)
      })
    )
  })

  afterEach(() => {
    for (const item of apps.splice(0)) {
      item.app.unmount()
      item.root.remove()
    }
    resetMicroConfirmForTests()
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  function mountChannel(channel: string, opts?: { mode?: 'icon' | 'slot'; toggled?: boolean }) {
    const root = document.createElement('div')
    document.body.appendChild(root)
    const toggledRef = ref(opts?.toggled ?? false)
    const app = createApp({
      setup() {
        return () =>
          h(
            AppMicroConfirm,
            {
              channel,
              mode: opts?.mode ?? 'icon',
              toggled: toggledRef.value
            },
            () => h('span', { class: 'test-base-icon' }, 'base')
          )
      }
    })
    app.mount(root)
    apps.push({ app, root })
    const stage = root.querySelector<HTMLElement>('.mc-stage')!
    mockStageRect(stage)
    return { root, stage, toggledRef }
  }

  it('成功停留 1.2s 自动回落；连点重置计时器不叠加', async () => {
    const { stage } = mountChannel('test:copy')

    triggerMicroConfirm('test:copy', 'success', { announce: '已复制' })
    await nextTick()
    expect(stage.getAttribute('data-mc-state')).toBe('success')

    // 800ms 时连点：原定时器须取消，再过 600ms（累计 1400ms）仍保持 success
    vi.advanceTimersByTime(800)
    triggerMicroConfirm('test:copy', 'success', { announce: '已复制' })
    await nextTick()
    vi.advanceTimersByTime(600)
    await nextTick()
    expect(stage.getAttribute('data-mc-state')).toBe('success')

    // 从第二次点击起满 1200ms 后归位 idle
    vi.advanceTimersByTime(600)
    await nextTick()
    expect(stage.getAttribute('data-mc-state')).toBe('idle')
  })

  it('失败停留 1.5s 且不触发散花', async () => {
    const { stage } = mountChannel('test:fail')

    triggerMicroConfirm('test:fail', 'error', { confetti: true, announce: '复制失败' })
    await nextTick()
    expect(stage.getAttribute('data-mc-state')).toBe('error')
    expect(document.querySelectorAll('.mc-particle').length).toBe(0)

    vi.advanceTimersByTime(MICRO_CONFIRM_SUCCESS_HOLD_MS)
    await nextTick()
    expect(stage.getAttribute('data-mc-state')).toBe('error')

    vi.advanceTimersByTime(MICRO_CONFIRM_ERROR_HOLD_MS - MICRO_CONFIRM_SUCCESS_HOLD_MS)
    await nextTick()
    expect(stage.getAttribute('data-mc-state')).toBe('idle')
  })

  it('散花成功态生成 12 粒粒子，连点回收旧批次不堆叠', async () => {
    mountChannel('test:confetti')

    triggerMicroConfirm('test:confetti', 'success', { confetti: true, announce: '导出完成' })
    await nextTick()
    expect(document.querySelectorAll('.mc-particle').length).toBe(MICRO_CONFIRM_CONFETTI_COUNT)

    // 连点后仍为 12 粒（旧批次被清理，绝不叠成 24 粒）
    triggerMicroConfirm('test:confetti', 'success', { confetti: true, announce: '导出完成' })
    await nextTick()
    expect(document.querySelectorAll('.mc-particle').length).toBe(MICRO_CONFIRM_CONFETTI_COUNT)
  })

  it('Reduced Motion：散花完全关闭，只留对勾 1.2s', async () => {
    mockMatchMedia(true)
    const { stage } = mountChannel('test:rm')

    triggerMicroConfirm('test:rm', 'success', { confetti: true, announce: '首次保存' })
    await nextTick()
    expect(stage.getAttribute('data-mc-state')).toBe('success')
    expect(document.querySelectorAll('.mc-particle').length).toBe(0)

    vi.advanceTimersByTime(MICRO_CONFIRM_SUCCESS_HOLD_MS)
    await nextTick()
    expect(stage.getAttribute('data-mc-state')).toBe('idle')
  })

  it('aria-live="polite" 播报存在且同文案连点防吞', async () => {
    mountChannel('test:live')

    triggerMicroConfirm('test:live', 'success', { announce: '已复制' })
    vi.advanceTimersByTime(20)
    const region = document.querySelector<HTMLElement>('[data-yiveno-mc-live]')
    expect(region).toBeTruthy()
    expect(region!.getAttribute('aria-live')).toBe('polite')
    const first = region!.textContent

    triggerMicroConfirm('test:live', 'success', { announce: '已复制' })
    vi.advanceTimersByTime(20)
    const second = region!.textContent
    expect(first?.replace(/\u200B/g, '')).toBe('已复制')
    expect(second?.replace(/\u200B/g, '')).toBe('已复制')
    expect(second).not.toBe(first)
  })

  it('双态切换成功 1.2s 后回落新稳态（toggled=true）', async () => {
    const { stage, toggledRef } = mountChannel('test:toggle', { toggled: false })
    toggledRef.value = true
    triggerMicroConfirm('test:toggle', 'success')
    await nextTick()
    expect(stage.getAttribute('data-mc-state')).toBe('success')
    expect(stage.getAttribute('data-mc-toggled')).toBe('true')

    vi.advanceTimersByTime(MICRO_CONFIRM_SUCCESS_HOLD_MS)
    await nextTick()
    expect(stage.getAttribute('data-mc-state')).toBe('idle')
    expect(stage.getAttribute('data-mc-toggled')).toBe('true')
  })

  it('局部 useMicroConfirm 控制器正常切换并自清理', async () => {
    const root = document.createElement('div')
    document.body.appendChild(root)
    let api!: ReturnType<typeof useMicroConfirm>
    const app = createApp({
      setup() {
        api = useMicroConfirm({ id: 'local:test' })
        return () =>
          h(AppMicroConfirm, { state: api.state.value, runKey: api.runKey.value }, () => 'icon')
      }
    })
    app.mount(root)
    apps.push({ app, root })

    api.confirm({ announce: '已保存' })
    await nextTick()
    expect(root.querySelector('.mc-stage')?.getAttribute('data-mc-state')).toBe('success')
    expect(api.runKey.value).toBe(1)
  })
})

describe('操作反馈迁移反双轨与架构红线契约', () => {
  it('动画总开关不关微确认：微确认核心与控制器均不依赖 interfaceAnimationEnabled', () => {
    const coreSrc = readFileSync(resolve(EXTENSION_SRC, 'core/feedback/micro-confirm.ts'), 'utf8')
    const uiSrc = readFileSync(resolve(EXTENSION_SRC, 'ui/use-micro-confirm.ts'), 'utf8')
    expect(coreSrc).not.toMatch(/import[^\n]*interface-animation/)
    expect(uiSrc).not.toMatch(/import[^\n]*interface-animation/)
    expect(uiSrc).not.toMatch(/interfaceAnimationEnabled\s*\(/)
  })

  it('已删除旧 copy-instruction-feedback 双轨实现，且各接入点不再弹旧成功 Toast', () => {
    expect(
      existsSync(resolve(EXTENSION_SRC, 'core/preferences/copy-instruction-feedback.ts'))
    ).toBe(false)

    const detailSrc = readFileSync(resolve(EXTENSION_SRC, 'pages/detail/Detail.vue'), 'utf8')
    expect(detailSrc).not.toContain("showToastSuccess(t('detail_copy_original_done'))")

    const vaultSrc = readFileSync(resolve(EXTENSION_SRC, 'pages/vault/Vault.vue'), 'utf8')
    expect(vaultSrc).not.toContain('showToastSuccess')

    const persSrc = readFileSync(
      resolve(EXTENSION_SRC, 'pages/settings/SettingsPersonalizationPanel.vue'),
      'utf8'
    )
    expect(persSrc).not.toContain('copy-instruction-feedback')
    expect(persSrc).not.toContain(
      "showToastSuccess(props.t('settings_personalization_instruction_copied'))"
    )
    expect(persSrc).not.toContain(
      "showToastSuccess(props.t('settings_personalization_export_done'))"
    )

    const migrationSrc = readFileSync(
      resolve(EXTENSION_SRC, 'pages/shared/use-login-migration-dialog.ts'),
      'utf8'
    )
    expect(migrationSrc).not.toContain(
      "showToastSuccess(t('settings_login_migration_import_done'))"
    )
    expect(migrationSrc).not.toContain("showToastSuccess(t('settings_login_migration_export_done'")
  })
})
