/**
 * AppMicroConfirm + useMicroConfirm 行为与反双轨契约测试：
 * - 成功 1.2s / 失败 1.5s；连点重置不叠加；
 * - 散花 12 粒（Reduced Motion 关闭只留对勾；失败禁散花）；
 * - aria-live="polite" 播报且连点同文案防吞；
 * - 动画总开关不关微确认；
 * - 接入点已删除旧成功 Toast，不留双轨。
 */
import { createApp, h, nextTick, ref, type App } from 'vue'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import {
  MICRO_CONFIRM_CONFETTI_COUNT,
  MICRO_CONFIRM_ERROR_HOLD_MS,
  MICRO_CONFIRM_LABEL_EXIT_MS,
  MICRO_CONFIRM_LABEL_GAP_PX,
  MICRO_CONFIRM_SUCCESS_HOLD_MS,
  MICRO_FEEDBACK_PLACEMENTS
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

    api.confirm({ label: '已保存', announce: '已保存' })
    await nextTick()
    expect(root.querySelector('.mc-stage')?.getAttribute('data-mc-state')).toBe('success')
    expect(api.runKey.value).toBe(1)
  })

  it('icon 上方浮现文案与对勾/红叉停留同步，淡出后清理；不传 label 不渲染任何默认文案', async () => {
    mountChannel('test:float-label')

    // 未传 label：不渲染浮现文案（禁止组件内默认兜底文案）
    triggerMicroConfirm('test:float-label', 'success')
    await nextTick()
    expect(document.querySelector('.mc-float-label')).toBeNull()

    // 复制成功浮文定版：无 icon、居中；Teleport→body；与对勾同步停留 1200ms，随后切 idle 并在 150ms 淡出后移除
    triggerMicroConfirm('test:float-label', 'success', {
      label: '已复制'
    })
    await nextTick()
    const okLabel = document.querySelector<HTMLElement>('.mc-float-label')
    expect(okLabel).toBeTruthy()
    expect(okLabel!.textContent?.replace(/\u200B/g, '').trim()).toBe('已复制')
    expect(okLabel!.querySelector('.mc-float-label__icon')).toBeNull()
    expect(okLabel!.getAttribute('data-mc-label-state')).toBe('success')

    vi.advanceTimersByTime(MICRO_CONFIRM_SUCCESS_HOLD_MS)
    await nextTick()
    expect(document.querySelector('.mc-float-label')?.getAttribute('data-mc-label-state')).toBe(
      'idle'
    )

    vi.advanceTimersByTime(MICRO_CONFIRM_LABEL_EXIT_MS)
    await nextTick()
    expect(document.querySelector('.mc-float-label')).toBeNull()

    // 非复制浮文仍可传 labelIcon（口径不变）
    triggerMicroConfirm('test:float-label', 'success', {
      label: '已保存',
      labelIcon: 'check'
    })
    await nextTick()
    const savedLabel = document.querySelector<HTMLElement>('.mc-float-label')
    expect(savedLabel?.textContent?.trim()).toContain('已保存')
    expect(savedLabel?.querySelector('.mc-float-label__icon')).toBeTruthy()

    vi.advanceTimersByTime(MICRO_CONFIRM_SUCCESS_HOLD_MS + MICRO_CONFIRM_LABEL_EXIT_MS)
    await nextTick()
    expect(document.querySelector('.mc-float-label')).toBeNull()

    // 失败态：浮现失败文案停留 1500ms
    triggerMicroConfirm('test:float-label', 'error', { label: '复制失败' })
    await nextTick()
    const errLabel = document.querySelector<HTMLElement>('.mc-float-label')
    expect(errLabel?.textContent?.trim()).toBe('复制失败')
    expect(errLabel?.getAttribute('data-mc-label-state')).toBe('error')

    vi.advanceTimersByTime(MICRO_CONFIRM_SUCCESS_HOLD_MS)
    await nextTick()
    expect(document.querySelector('.mc-float-label')?.getAttribute('data-mc-label-state')).toBe(
      'error'
    )

    vi.advanceTimersByTime(MICRO_CONFIRM_ERROR_HOLD_MS - MICRO_CONFIRM_SUCCESS_HOLD_MS)
    await nextTick()
    expect(document.querySelector('.mc-float-label')?.getAttribute('data-mc-label-state')).toBe(
      'idle'
    )
  })

  it('Reduced Motion：浮现文案停留 1.2s 后直消无淡出延迟', async () => {
    mockMatchMedia(true)
    mountChannel('test:rm-label')

    triggerMicroConfirm('test:rm-label', 'success', { label: 'Copied', confetti: true })
    await nextTick()
    const rmLabel = document.querySelector<HTMLElement>('.mc-float-label')
    expect(rmLabel?.textContent?.replace(/\u200B/g, '').trim()).toBe('Copied')
    expect(rmLabel?.querySelector('.mc-float-label__icon')).toBeNull()
    expect(document.querySelectorAll('.mc-particle').length).toBe(0)

    vi.advanceTimersByTime(MICRO_CONFIRM_SUCCESS_HOLD_MS)
    await nextTick()
    expect(document.querySelector('.mc-float-label')).toBeNull()
  })

  it('2-101-3：浮文双层纯 CSS 结构（外层定位无内联 left/top，内层承载文案与浮入动画）', async () => {
    const root = document.createElement('div')
    document.body.appendChild(root)
    const app = createApp({
      setup() {
        return () =>
          h('button', { type: 'button', class: 'excerpt-card-act-btn' }, [
            h(AppMicroConfirm, { channel: 'test:css-center', size: '14px' }, () =>
              h('span', { class: 'test-base-icon' }, 'base')
            )
          ])
      }
    })
    app.mount(root)
    apps.push({ app, root })

    triggerMicroConfirm('test:css-center', 'success', { label: '已复制' })
    await nextTick()

    const stage = root.querySelector<HTMLElement>('.mc-stage')!
    const label = stage.querySelector<HTMLElement>('[data-testid="mc-float-label"]')
    expect(label).toBeTruthy()
    expect(label!.style.left).toBe('')
    expect(label!.style.top).toBe('')
    expect(label!.classList.contains('mc-float-label--end')).toBe(false)
    const inner = label!.querySelector<HTMLElement>('.mc-float-label__inner')
    expect(inner).toBeTruthy()
    expect(inner!.textContent?.trim()).toBe('已复制')
    expect(inner!.querySelector('.mc-float-label__icon')).toBeNull()
    expect(MICRO_CONFIRM_LABEL_GAP_PX).toBe(8)
  })

  it('label-align="end" 仅通过纯 CSS 修饰类切换右缘对齐，不写内联像素', async () => {
    const root = document.createElement('div')
    document.body.appendChild(root)
    const app = createApp({
      setup() {
        return () =>
          h(AppMicroConfirm, { channel: 'test:css-end', mode: 'slot', labelAlign: 'end' })
      }
    })
    app.mount(root)
    apps.push({ app, root })

    triggerMicroConfirm('test:css-end', 'success', { label: '已生效' })
    await nextTick()

    const label = root.querySelector<HTMLElement>('[data-testid="mc-float-label"]')
    expect(label).toBeTruthy()
    expect(label!.classList.contains('mc-float-label--end')).toBe(true)
    expect(label!.getAttribute('data-placement')).toBe('topRight')
    expect(label!.style.left).toBe('')
    expect(label!.style.top).toBe('')
  })

  it('2-101-6：placement 默认 top，支持 bottom / right 等 12 方向且零内联定位像素', async () => {
    const cases = [
      { channel: 'test:pl-default', placement: undefined, expected: 'top' },
      { channel: 'test:pl-bottom', placement: 'bottom' as const, expected: 'bottom' },
      { channel: 'test:pl-right', placement: 'right' as const, expected: 'right' }
    ]
    for (const c of cases) {
      const root = document.createElement('div')
      document.body.appendChild(root)
      const app = createApp({
        setup() {
          return () =>
            h('button', { type: 'button' }, [
              h(
                AppMicroConfirm,
                {
                  channel: c.channel,
                  ...(c.placement ? { placement: c.placement } : {}),
                  size: '16px'
                },
                () => h('span', 'icon')
              )
            ])
        }
      })
      app.mount(root)
      apps.push({ app, root })

      triggerMicroConfirm(c.channel, 'success', { label: '已保存' })
      await nextTick()

      const label = root.querySelector<HTMLElement>('[data-testid="mc-float-label"]')
      expect(label).toBeTruthy()
      expect(label!.getAttribute('data-placement')).toBe(c.expected)
      expect(label!.style.left).toBe('')
      expect(label!.style.top).toBe('')
    }
  })
})

describe('操作反馈迁移反双轨与架构红线契约', () => {
  it('文案不写死：微确认共享组件与样式内严禁包含业务文案字面量', () => {
    const files = [
      resolve(EXTENSION_SRC, 'core/feedback/micro-confirm.ts'),
      resolve(EXTENSION_SRC, 'ui/use-micro-confirm.ts'),
      resolve(EXTENSION_SRC, 'ui/AppMicroConfirm.vue'),
      resolve(EXTENSION_SRC, 'ui/micro-confirm.css')
    ]
    const forbiddenLiterals =
      /已复制|复制失败|已保存|保存失败|已收藏|已置顶|已导入|导入失败|已导出|导出失败|已生效|未生效|首条已存|达成里程碑|\bCopied\b|\bCopy failed\b|\bSaved\b|\bSave failed\b|\bFavorited\b|\bPinned\b|\bImported\b|\bExported\b|\bUpdated\b|\bUpdate failed\b/

    for (const file of files) {
      const src = readFileSync(file, 'utf8')
      expect(src, file).not.toMatch(forbiddenLiterals)
    }
  })

  it('2-101-3 铁律：浮现文案纯 CSS Anchor + 外层 translateX(-50%) + 内层浮入动画，零 JS 量测/定位', () => {
    const css = readFileSync(resolve(EXTENSION_SRC, 'ui/micro-confirm.css'), 'utf8')
    const vue = readFileSync(resolve(EXTENSION_SRC, 'ui/AppMicroConfirm.vue'), 'utf8')
    const core = readFileSync(resolve(EXTENSION_SRC, 'core/feedback/micro-confirm.ts'), 'utf8')
    const hook = readFileSync(resolve(EXTENSION_SRC, 'ui/use-micro-confirm.ts'), 'utf8')
    expect(css).toContain('--mc-label-float: 6px;')
    expect(css).toContain('--mc-label-gap: 8px;')
    expect(core).toMatch(/MICRO_CONFIRM_LABEL_GAP_PX\s*=\s*8/)
    expect(core).not.toContain('resolveMicroConfirmLabelPlacement')
    expect(core).not.toContain('MICRO_CONFIRM_LABEL_EDGE_PAD_PX')

    // CSS 外层：Anchor Positioning + translateX(-50%) 居中，不做动画
    expect(css).toMatch(/anchor-name:\s*--mc-label-anchor/)
    expect(css).toMatch(/anchor-scope:\s*--mc-label-anchor/)
    expect(css).toMatch(/\.mc-float-label\s*\{[\s\S]*?position:\s*fixed/)
    expect(css).toMatch(/\.mc-float-label\s*\{[\s\S]*?position-anchor:\s*--mc-label-anchor/)
    expect(css).toMatch(/\.mc-float-label\s*\{[\s\S]*?left:\s*anchor\(center\)/)
    expect(css).toMatch(
      /\.mc-float-label\s*\{[\s\S]*?bottom:\s*calc\(anchor\(top\)\s*\+\s*var\(--mc-label-gap\)\)/
    )
    expect(css).toMatch(/\.mc-float-label\s*\{[\s\S]*?transform:\s*translateX\(-50%\)/)
    expect(css).toMatch(/\.mc-float-label\s*\{[\s\S]*?pointer-events:\s*none/)

    // CSS 内层：视觉外观 + 浮入动画，与外层 translateX(-50%) 彻底解耦
    expect(css).toMatch(/\.mc-float-label__inner\s*\{[\s\S]*?white-space:\s*nowrap/)
    expect(css).toMatch(/\.mc-float-label__inner\s*\{[\s\S]*?transform:\s*translateY\(0\)/)
    expect(css).toMatch(
      /\.mc-float-label\[data-mc-label-state='error'\]\s+\.mc-float-label__inner[\s\S]*?var\(--danger\)/
    )
    expect(css).toContain('mc-label-float-in')
    expect(css).toContain('position-try-fallbacks: flip-block')
    expect(css).toContain('position-try-fallbacks: flip-inline')
    for (const dir of MICRO_FEEDBACK_PLACEMENTS) {
      if (dir === 'top') continue
      expect(css, `micro-confirm.css 缺少 placement=${dir}`).toContain(
        `.mc-float-label[data-placement='${dir}']`
      )
    }
    expect(css).not.toContain('mc-float-label--below')
    expect(css).not.toContain('mc-label-float-in-below')

    // Reduced Motion 只停内层动画，不得清除外层 .mc-float-label 的 translateX(-50%)
    const rmBlock = css.slice(css.indexOf('@media (prefers-reduced-motion: reduce)'))
    expect(rmBlock).toContain('.mc-float-label__inner')
    expect(rmBlock).not.toMatch(/\.mc-float-label\s*\{/)

    // AppMicroConfirm.vue 零 JS 量测/定位/scroll/resize/Teleport
    expect(vue).not.toMatch(/<Teleport/)
    expect(vue).not.toContain('getBoundingClientRect')
    expect(vue).not.toContain('offsetWidth')
    expect(vue).not.toContain('offsetHeight')
    expect(vue).not.toContain('resolveMicroConfirmLabelPlacement')
    expect(vue).not.toContain('resolvePlacementHost')
    expect(vue).not.toContain('requestAnimationFrame')
    expect(vue).not.toContain('addEventListener')
    expect(vue).toContain('mc-float-label__inner')
    expect(vue).toContain('mc-float-label--end')
    expect(vue).toContain('resolvedLabelIcon')
    expect(vue).toContain('mc-float-label__icon')
    expect(hook).toContain('labelIcon?: AppIconName')
    expect(hook).toContain('labelIcon.value')
  })

  it('全站 AppMicroConfirm 接入点共用 Teleport 浮层，无局部改写裁切定位', () => {
    function collectFiles(dir: string, out: string[] = []): string[] {
      for (const ent of readdirSync(dir, { withFileTypes: true })) {
        const full = join(dir, ent.name)
        if (ent.isDirectory()) {
          collectFiles(full, out)
        } else if (
          (ent.name.endsWith('.vue') || ent.name.endsWith('.ts')) &&
          !ent.name.includes('.test.')
        ) {
          out.push(full)
        }
      }
      return out
    }

    const hosts = collectFiles(resolve(EXTENSION_SRC, 'pages'))
      .concat(collectFiles(resolve(EXTENSION_SRC, 'ui')))
      .filter(abs => {
        const src = readFileSync(abs, 'utf8')
        return (
          src.includes('AppMicroConfirm') ||
          src.includes('confirm-channel=') ||
          src.includes('confirmChannel')
        )
      })
      .map(abs => relative(EXTENSION_SRC, abs).split('\\').join('/'))
      .sort()

    expect(hosts).toEqual([
      'pages/detail/Detail.vue',
      'pages/detail/DetailNoteFormModal.vue',
      'pages/detail/DetailNoteTimeline.vue',
      'pages/settings/SettingsPersonalizationPanel.vue',
      'pages/settings/SettingsSectionPanels.vue',
      'pages/shared/LoginMigrationDialog.vue',
      'pages/sidepanel/RecallResultCard.vue',
      'pages/vault/ExcerptVaultList.vue',
      'pages/vault/Vault.vue',
      'ui/AppConfirmModal.vue',
      'ui/AppInlineEditable.vue',
      'ui/AppMicroConfirm.vue',
      'ui/AppSwitch.vue'
    ])

    for (const rel of hosts) {
      if (rel === 'ui/AppMicroConfirm.vue') {
        continue
      }
      const src = readFileSync(resolve(EXTENSION_SRC, rel), 'utf8')
      expect(src, rel).not.toMatch(/\.mc-float-label\s*\{/)
      expect(src, rel).not.toMatch(/mc-float-label[\s\S]{0,80}overflow\s*:/)
    }
  })

  it('micro_confirm_* 文案中英对称且非空', () => {
    const en = JSON.parse(
      readFileSync(resolve(EXTENSION_SRC, '../public/_locales/en/messages.json'), 'utf8')
    ) as Record<string, { message?: string }>
    const zh = JSON.parse(
      readFileSync(resolve(EXTENSION_SRC, '../public/_locales/zh_CN/messages.json'), 'utf8')
    ) as Record<string, { message?: string }>

    const requiredKeys = [
      'micro_confirm_copied',
      'micro_confirm_copy_failed',
      'micro_confirm_saved',
      'micro_confirm_save_failed',
      'micro_confirm_imported',
      'micro_confirm_import_failed',
      'micro_confirm_exported',
      'micro_confirm_export_failed',
      'micro_confirm_first_saved',
      'micro_confirm_milestone_reached',
      'micro_confirm_favorited',
      'micro_confirm_pinned',
      'micro_confirm_updated',
      'micro_confirm_update_failed'
    ]
    for (const key of requiredKeys) {
      expect(en[key]?.message?.trim(), `en:${key}`).toBeTruthy()
      expect(zh[key]?.message?.trim(), `zh_CN:${key}`).toBeTruthy()
    }
  })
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
    // 复制成功走微确认；删除成功走碎纸仪式，均不叠 tips
    expect(vaultSrc).not.toMatch(/batch-copy[\s\S]{0,500}showToastSuccess/)
    expect(vaultSrc).not.toMatch(/micro_confirm_copied[\s\S]{0,120}showToastSuccess/)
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

  it('复制 = 散花层级契约：全仓复制入口穷举防漏，成功必开 confetti + 已复制浮文，失败必禁散花', () => {
    function collectPageFiles(dir: string, out: string[] = []): string[] {
      for (const ent of readdirSync(dir, { withFileTypes: true })) {
        const full = join(dir, ent.name)
        if (ent.isDirectory()) {
          collectPageFiles(full, out)
        } else if (
          (ent.name.endsWith('.vue') || ent.name.endsWith('.ts')) &&
          !ent.name.includes('.test.')
        ) {
          out.push(full)
        }
      }
      return out
    }

    // 穷举 pages 目录下所有剪贴板写入入口，防后续新增复制入口漏接散花
    const copyWriteRe =
      /\bnavigator\.clipboard\.writeText\b|\bcopyTextToClipboard\s*\(|\bcopyDetailExportToClipboard\s*\(/
    const discoveredCopyFiles = collectPageFiles(resolve(EXTENSION_SRC, 'pages'))
      .filter(abs => copyWriteRe.test(readFileSync(abs, 'utf8')))
      .map(abs => relative(EXTENSION_SRC, abs).split('\\').join('/'))
      .sort()

    expect(discoveredCopyFiles).toEqual([
      'pages/detail/Detail.vue',
      'pages/settings/SettingsPersonalizationPanel.vue',
      'pages/sidepanel/RecallResultCard.vue',
      'pages/vault/ExcerptVaultList.vue',
      'pages/vault/Vault.vue'
    ])

    // 1. Detail 复制原文
    const detailSrc = readFileSync(resolve(EXTENSION_SRC, 'pages/detail/Detail.vue'), 'utf8')
    expect(detailSrc).toMatch(
      /triggerMicroConfirm\('detail:copy-original',\s*'success',\s*\{[\s\S]*?label:\s*t\('micro_confirm_copied'\)[\s\S]*?confetti:\s*true/
    )
    expect(detailSrc).toMatch(
      /triggerMicroConfirm\('detail:copy-original',\s*'error',\s*\{[\s\S]*?label:\s*t\('micro_confirm_copy_failed'\)/
    )
    expect(detailSrc).not.toMatch(
      /triggerMicroConfirm\('detail:copy-original',\s*'error',\s*\{[^}]*confetti:\s*true/
    )

    // 2. Vault 批量复制
    const vaultSrc = readFileSync(resolve(EXTENSION_SRC, 'pages/vault/Vault.vue'), 'utf8')
    expect(vaultSrc).toMatch(
      /triggerMicroConfirm\('vault:batch-copy',\s*'success',\s*\{[\s\S]*?label:\s*t\('micro_confirm_copied'\)[\s\S]*?confetti:\s*true/
    )
    expect(vaultSrc).toMatch(
      /triggerMicroConfirm\('vault:batch-copy',\s*'error',\s*\{[\s\S]*?label:\s*t\('micro_confirm_copy_failed'\)/
    )
    expect(vaultSrc).not.toMatch(
      /triggerMicroConfirm\('vault:batch-copy',\s*'error',\s*\{[^}]*confetti:\s*true/
    )

    // 3. Vault 摘录卡悬停复制（通道 vault:highlight-copy:<id>）
    const excerptListSrc = readFileSync(
      resolve(EXTENSION_SRC, 'pages/vault/ExcerptVaultList.vue'),
      'utf8'
    )
    expect(excerptListSrc).toMatch(
      /triggerMicroConfirm\(channel,\s*'success',\s*\{[\s\S]*?label:\s*t\('micro_confirm_copied'\)[\s\S]*?confetti:\s*true/
    )
    expect(excerptListSrc).toMatch(
      /triggerMicroConfirm\(channel,\s*'error',\s*\{[\s\S]*?label:\s*t\('micro_confirm_copy_failed'\)/
    )
    expect(excerptListSrc).not.toMatch(
      /triggerMicroConfirm\(channel,\s*'error',\s*\{[^}]*confetti:\s*true/
    )

    // 4. Settings 偏好与了解复制指令
    const persSrc = readFileSync(
      resolve(EXTENSION_SRC, 'pages/settings/SettingsPersonalizationPanel.vue'),
      'utf8'
    )
    expect(persSrc).toMatch(
      /triggerMicroConfirm\(COPY_INSTRUCTION_CHANNEL,\s*'success',\s*\{[\s\S]*?label:\s*props\.t\('micro_confirm_copied'\)[\s\S]*?confetti:\s*true/
    )
    expect(persSrc).toMatch(
      /triggerMicroConfirm\(COPY_INSTRUCTION_CHANNEL,\s*'error',\s*\{[\s\S]*?label:\s*props\.t\('micro_confirm_copy_failed'\)/
    )
    expect(persSrc).not.toMatch(
      /triggerMicroConfirm\(COPY_INSTRUCTION_CHANNEL,\s*'error',\s*\{[^}]*confetti:\s*true/
    )

    // 5. SidePanel Recall 卡悬停复制（通道 recall:card-copy:<id>）
    const recallSrc = readFileSync(
      resolve(EXTENSION_SRC, 'pages/sidepanel/RecallResultCard.vue'),
      'utf8'
    )
    expect(recallSrc).toMatch(
      /triggerMicroConfirm\(channel,\s*'success',\s*\{[\s\S]*?label:\s*t\('micro_confirm_copied'\)[\s\S]*?confetti:\s*true/
    )
    expect(recallSrc).toMatch(
      /triggerMicroConfirm\(channel,\s*'error',\s*\{[\s\S]*?label:\s*t\('micro_confirm_copy_failed'\)/
    )
    expect(recallSrc).not.toMatch(
      /triggerMicroConfirm\(channel,\s*'error',\s*\{[^}]*confetti:\s*true/
    )

    // 2-101-1：复制成功浮文一律不传 labelIcon（失败 circle_alert / 其它浮文 icon 不变）
    for (const [rel, src] of [
      ['pages/detail/Detail.vue', detailSrc],
      ['pages/vault/Vault.vue', vaultSrc],
      ['pages/vault/ExcerptVaultList.vue', excerptListSrc],
      ['pages/settings/SettingsPersonalizationPanel.vue', persSrc],
      ['pages/sidepanel/RecallResultCard.vue', recallSrc]
    ] as const) {
      expect(src, `${rel} 复制成功不得紧跟 labelIcon`).not.toMatch(
        /label:\s*(?:props\.)?t\('micro_confirm_copied'\),\s*labelIcon\s*:/
      )
      expect(src, `${rel} 不得再写 content_copy 浮文 icon`).not.toMatch(
        /labelIcon:\s*'content_copy'/
      )
    }

    // 2-101-1 / 2-101-3：复制浮文定版左右居中——复制通道宿主不得 label-align="end"
    for (const [rel, src] of [
      ['pages/vault/ExcerptVaultList.vue', excerptListSrc],
      ['pages/vault/Vault.vue', vaultSrc],
      ['pages/detail/Detail.vue', detailSrc],
      ['pages/settings/SettingsPersonalizationPanel.vue', persSrc],
      ['pages/sidepanel/RecallResultCard.vue', recallSrc]
    ] as const) {
      expect(src, `${rel} 复制 AppMicroConfirm 须默认居中`).not.toMatch(
        /<AppMicroConfirm\b[^>]*copy[^>]*label-align=["']end["']|<AppMicroConfirm\b[^>]*label-align=["']end["'][^>]*copy/i
      )
      expect(src, `${rel} 复制通道旁不得 label-align=end`).not.toMatch(
        /copyConfirmChannel\([^)]*\)[^>]{0,120}label-align=["']end["']|COPY_INSTRUCTION_CHANNEL[^>]{0,80}label-align=["']end["']/
      )
    }

    // 2-101-3：全仓枚举 label-align=end；复制类须零；仅 AppSwitch 开关旁槽保留
    function collectVueTs(dir: string, out: string[] = []): string[] {
      for (const ent of readdirSync(dir, { withFileTypes: true })) {
        const full = join(dir, ent.name)
        if (ent.isDirectory()) {
          collectVueTs(full, out)
        } else if (
          (ent.name.endsWith('.vue') || ent.name.endsWith('.ts')) &&
          !ent.name.includes('.test.')
        ) {
          out.push(full)
        }
      }
      return out
    }
    const endAlignHits: string[] = []
    for (const abs of collectVueTs(EXTENSION_SRC)) {
      const src = readFileSync(abs, 'utf8')
      if (
        /label-align=["']end["']|labelAlign:\s*['"]end['"]/.test(src) &&
        !abs.endsWith('AppMicroConfirm.vue')
      ) {
        endAlignHits.push(relative(EXTENSION_SRC, abs).split('\\').join('/'))
      }
    }
    expect(endAlignHits.sort()).toEqual(['ui/AppSwitch.vue'])
  })

  it('slot / icon 模式传 class 与透传属性：无 Extraneous non-props warn 且落到 .mc-stage 根节点', async () => {
    const vueSrc = readFileSync(resolve(EXTENSION_SRC, 'ui/AppMicroConfirm.vue'), 'utf8')
    expect(vueSrc).toMatch(
      /defineOptions\(\{\s*name:\s*'AppMicroConfirm',\s*inheritAttrs:\s*false\s*\}\)/
    )
    expect(vueSrc).toMatch(
      /<span[\s\S]*?ref="stageRef"[\s\S]*?v-bind="\$attrs"[\s\S]*?class="mc-stage"/
    )

    // 枚举全仓 mode="slot" 调用点，锁无多余布局 class 传参
    function collectVueFiles(dir: string, out: string[] = []): string[] {
      for (const ent of readdirSync(dir, { withFileTypes: true })) {
        const full = join(dir, ent.name)
        if (ent.isDirectory()) {
          collectVueFiles(full, out)
        } else if (ent.name.endsWith('.vue') && !ent.name.includes('.test.')) {
          out.push(full)
        }
      }
      return out
    }

    const slotTagRe = /<AppMicroConfirm\b[^>]*\bmode=["']slot["'][^>]*>/g
    const slotFiles: string[] = []
    for (const abs of collectVueFiles(EXTENSION_SRC)) {
      const src = readFileSync(abs, 'utf8')
      const matches = src.match(slotTagRe)
      if (!matches) {
        continue
      }
      const rel = relative(EXTENSION_SRC, abs).split('\\').join('/')
      slotFiles.push(rel)
      for (const tag of matches) {
        expect(tag, `${rel}: slot 模式不应传冗余 class`).not.toMatch(/\s:?class=/)
      }
    }
    expect(slotFiles.sort()).toEqual([
      'pages/detail/DetailNoteFormModal.vue',
      'pages/settings/SettingsSectionPanels.vue',
      'ui/AppSwitch.vue'
    ])

    const timelineSrc = readFileSync(
      resolve(EXTENSION_SRC, 'pages/detail/DetailNoteTimeline.vue'),
      'utf8'
    )
    expect(timelineSrc).not.toContain('detail-note-edit-mc')

    // 运行时挂载 slot / icon 两种模式并传入 class / style / data-testid，断言零 Vue warn
    const warnings: string[] = []
    const consoleWarnSpy = vi.spyOn(console, 'warn').mockImplementation((...args: unknown[]) => {
      warnings.push(args.map(String).join(' '))
    })
    const mounted: Array<{ app: App; root: HTMLElement }> = []
    try {
      for (const mode of ['slot', 'icon'] as const) {
        const root = document.createElement('div')
        document.body.appendChild(root)
        const channel = `test:attrs-${mode}`
        const app = createApp({
          setup() {
            return () =>
              h(
                AppMicroConfirm,
                {
                  mode,
                  channel,
                  size: '16px',
                  class: 'custom-host-class',
                  style: { marginInlineEnd: '4px' },
                  'data-testid': `mc-${mode}-attrs`
                },
                mode === 'icon' ? { default: () => h('span', 'I') } : undefined
              )
          }
        })
        app.config.warnHandler = msg => {
          warnings.push(msg)
        }
        app.mount(root)
        mounted.push({ app, root })

        const stage = root.querySelector('.mc-stage') as HTMLElement | null
        expect(stage, `mode=${mode} 应渲染 .mc-stage`).not.toBeNull()
        expect(stage?.classList.contains('custom-host-class')).toBe(true)
        expect(stage?.classList.contains('mc-stage--slot')).toBe(mode === 'slot')
        expect(stage?.getAttribute('data-testid')).toBe(`mc-${mode}-attrs`)
        expect(stage?.style.marginInlineEnd).toBe('4px')
        expect(stage?.style.getPropertyValue('--mc-icon-size')).toBe('16px')

        mockStageRect(stage!)
        triggerMicroConfirm(channel, 'success', { label: '已保存' })
        await nextTick()
        const floatLabel = document.body.querySelector(
          '[data-testid="mc-float-label"]'
        ) as HTMLElement | null
        expect(floatLabel?.textContent?.trim()).toBe('已保存')
        expect(floatLabel?.classList.contains('custom-host-class')).toBe(false)
      }

      expect(warnings).toEqual([])
      expect(warnings.some(msg => msg.includes('Extraneous non-props'))).toBe(false)
    } finally {
      for (const item of mounted) {
        item.app.unmount()
        item.root.remove()
      }
      resetMicroConfirmForTests()
      consoleWarnSpy.mockRestore()
    }
  })

  it('其他日常操作（开关 / 重命名 / 批注）保持 L1 微确认，不开散花', () => {
    const plainFiles = [
      'pages/detail/DetailNoteTimeline.vue',
      'pages/detail/DetailNoteFormModal.vue',
      'pages/settings/use-settings-page-account.ts',
      'pages/settings/use-settings-page-selection.ts',
      'pages/settings/use-settings-page-locale.ts',
      'pages/settings/use-settings-page-voice.ts',
      'pages/settings/use-settings-page-ai.ts',
      'pages/settings/use-settings-page-bookmark.ts',
      'pages/settings/use-settings-page-sync-actions.ts'
    ]
    for (const rel of plainFiles) {
      const src = readFileSync(resolve(EXTENSION_SRC, rel), 'utf8')
      expect(src, rel).not.toMatch(/confetti:\s*true/)
    }
  })
})
