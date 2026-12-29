/**
 * Vault 手动录入弹窗几何：lg 封顶零滚动；内容框 min-height 0 内滚；浮动 label 顶垫不叠字。
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

import { createApp, h, nextTick, type App } from 'vue'
import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/infrastructure/i18n/t', () => ({
  t: (key: string) => key
}))

vi.mock('@/infrastructure/messaging/background-client', () => ({
  captureManualTextExcerpt: vi.fn(),
  completeManualExcerptTitle: vi.fn(),
  fetchUserSettings: vi.fn(async () => ({
    ok: true,
    settings: { aiFeaturesEnabled: true }
  }))
}))

import ManualExcerptCaptureModal from '@/pages/vault/ManualExcerptCaptureModal.vue'

const modalVuePath = resolve(import.meta.dirname, 'ManualExcerptCaptureModal.vue')
const brandCssPath = resolve(
  import.meta.dirname,
  '../../../../packages/design-tokens/css/brand.css'
)
const appModalPath = resolve(import.meta.dirname, '../../ui/AppModal.vue')
const appTextareaPath = resolve(import.meta.dirname, '../../ui/AppTextarea.vue')

describe('手动录入弹窗几何契约', () => {
  const mounts: App[] = []

  afterEach(() => {
    for (const app of mounts.splice(0)) {
      app.unmount()
    }
    document.body.replaceChildren()
  })

  it('token：lg 宽 30.1875rem、高上限 92vh；控件底色；label 顶垫；无 40vh 主路径', () => {
    const brand = readFileSync(brandCssPath, 'utf8')
    expect(brand).toMatch(/--app-modal-width-lg:\s*30\.1875rem/)
    expect(brand).toMatch(/--app-modal-max-height-lg:\s*92vh/)
    expect(brand).toMatch(/--manual-excerpt-control-bg:\s*var\(--surface\)/)
    expect(brand).toMatch(/--manual-excerpt-control-bg-focus:\s*var\(--surface-2\)/)
    expect(brand).toMatch(/--manual-excerpt-label-pad-top:/)

    const vue = readFileSync(modalVuePath, 'utf8')
    expect(vue).not.toMatch(/--app-textarea-max-height:\s*40vh\b/)
    expect(vue).not.toMatch(/40vh/)
    expect(vue).toMatch(/size="lg"/)
    expect(vue).toMatch(/body-overflow="hidden"/)
    expect(vue).toMatch(/chrome="borderless"/)
  })

  it('面板 overflow hidden；内容滚动层 min-height 0 + overflow-y auto + field-sizing fixed', () => {
    const appModal = readFileSync(appModalPath, 'utf8')
    expect(appModal).toMatch(/\.app-modal\s*\{[\s\S]*?overflow:\s*hidden/)
    expect(appModal).toMatch(
      /\.app-modal--body-hidden\s+\.app-modal__body\s*\{[\s\S]*?overflow:\s*hidden/
    )
    expect(appModal).toMatch(/--app-modal-max-height-lg/)

    const vue = readFileSync(modalVuePath, 'utf8')
    expect(vue).toMatch(/\.manual-excerpt-form\s*\{[\s\S]*?overflow:\s*hidden/)
    expect(vue).toMatch(/\.manual-excerpt-body-scroll\s*\{[\s\S]*?min-height:\s*0/)
    expect(vue).toMatch(
      /\.manual-excerpt-body-scroll\s*\{[\s\S]*?--app-textarea-overflow-y:\s*auto/
    )
    expect(vue).toMatch(
      /\.manual-excerpt-body-scroll\s*\{[\s\S]*?--app-textarea-field-sizing:\s*fixed/
    )
    expect(vue).toMatch(/\.manual-excerpt-field--body\s*\{[\s\S]*?min-height:\s*0/)
  })

  it('内容 label 在外壳、不在滚动容器内（源码 + 挂载）', async () => {
    const vue = readFileSync(modalVuePath, 'utf8')
    const template = vue.split('<style')[0] ?? vue
    // 模板：label 与 scroll 并列于 shell；scroll 内仅 AppTextarea
    expect(template).toMatch(
      /class="manual-excerpt-body-shell"[\s\S]*?class="manual-excerpt-body-label"[\s\S]*?class="manual-excerpt-body-scroll"/
    )
    expect(template).toMatch(/<div class="manual-excerpt-body-scroll">\s*<AppTextarea/)
    expect(template).not.toMatch(
      /class="manual-excerpt-body-scroll"[\s\S]*?manual-excerpt-body-label/
    )

    const root = document.createElement('div')
    document.body.appendChild(root)
    const app = createApp({
      render() {
        return h(ManualExcerptCaptureModal, { open: true })
      }
    })
    app.mount(root)
    mounts.push(app)
    await nextTick()
    await nextTick()

    const shell = document.body.querySelector('.manual-excerpt-body-shell')
    const scroll = document.body.querySelector('.manual-excerpt-body-scroll')
    const bodyLabel = document.body.querySelector('.manual-excerpt-body-label')
    expect(shell).toBeTruthy()
    expect(scroll).toBeTruthy()
    expect(bodyLabel).toBeTruthy()
    expect(shell!.contains(bodyLabel!)).toBe(true)
    expect(scroll!.contains(bodyLabel!)).toBe(false)
    expect(bodyLabel!.closest('.manual-excerpt-body-scroll')).toBeNull()
  })

  it('AppTextarea chrome=borderless 可选；默认仍有边框通道；field-height 变量', () => {
    const ta = readFileSync(appTextareaPath, 'utf8')
    expect(ta).toMatch(/chrome\?: 'default' \| 'borderless'/)
    expect(ta).toMatch(/chrome: 'default'/)
    expect(ta).toMatch(/app-textarea-field--borderless/)
    expect(ta).toMatch(/border: var\(--app-textarea-border, 1px solid var\(--border-control\)\)/)
    expect(ta).toMatch(/--app-textarea-field-height/)
  })

  it('其它三控件浮动 label 顶垫；挂载 header/actions；内容用外壳 label', async () => {
    const vue = readFileSync(modalVuePath, 'utf8')
    expect(vue).toMatch(/--app-textarea-padding-top:\s*var\(--manual-excerpt-label-pad-top\)/)
    expect(vue).toMatch(/--app-input-padding:\s*var\(--manual-excerpt-label-pad-top\)/)
    expect(vue).toMatch(/\.manual-excerpt-float-label\s*\{[\s\S]*?position:\s*absolute/)
    expect(vue).not.toMatch(/\.manual-excerpt-float-label:focus/)
    expect(vue).not.toMatch(/float-label--filled|float-label--empty/)

    const root = document.createElement('div')
    document.body.appendChild(root)
    const app = createApp({
      render() {
        return h(ManualExcerptCaptureModal, { open: true })
      }
    })
    app.mount(root)
    mounts.push(app)
    await nextTick()
    await nextTick()

    // 标题/来源/附注仍浮动；内容改外壳 label
    expect(document.body.querySelectorAll('.manual-excerpt-float-label').length).toBe(3)
    expect(document.body.querySelector('.manual-excerpt-body-label')).toBeTruthy()
    expect(document.body.querySelector('.app-modal--lg')).toBeTruthy()
    expect(document.body.querySelector('.app-modal--body-hidden')).toBeTruthy()
    expect(document.body.querySelector('.app-modal__header')).toBeTruthy()
    expect(document.body.querySelector('.app-modal__actions')).toBeTruthy()
    expect(document.body.querySelector('.app-textarea-field--borderless')).toBeTruthy()
    expect(document.body.querySelector('#manual-excerpt-body')).toBeTruthy()
  })
})
