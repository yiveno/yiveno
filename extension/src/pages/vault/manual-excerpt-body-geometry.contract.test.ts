/**
 * Vault 手动录入弹窗契约（方案 B · 暖纸留档卡）：
 * 1) 旧四块浮动 label 表单与旧 token 清零不留双轨；
 * 2) 100% 还原 preview.html 暖纸色值与间距：--app-input-bg: transparent 挂父级包裹层彻底去白底；
 * 3) 标题与内容均必填（手填优先 user / AI 生成 llm；core 层兜底不留空）；
 * 4) 移除多余三句引导文案（无 sub-cue、常态底栏安静零说教）；
 * 5) 360px 窄宽适配与零跳变。
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

import { createApp, h, nextTick, type App } from 'vue'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { normalizeManualTextExcerpt } from '@/core/capture/manual-text-excerpt'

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

describe('手动录入暖纸留档卡（方案 B）几何与表单契约', () => {
  const mounts: App[] = []

  afterEach(() => {
    for (const app of mounts.splice(0)) {
      app.unmount()
    }
    document.body.replaceChildren()
  })

  it('旧四块浮动 label 表单与旧 token 彻底清零，不留双轨', () => {
    const brand = readFileSync(brandCssPath, 'utf8')
    expect(brand).not.toMatch(/--manual-excerpt-control-bg\b/)
    expect(brand).not.toMatch(/--manual-excerpt-control-bg-focus\b/)
    expect(brand).not.toMatch(/--manual-excerpt-note-height\b/)
    expect(brand).not.toMatch(/--manual-excerpt-label-pad-top\b/)
    expect(brand).not.toMatch(/--manual-excerpt-required\b/)
    expect(brand).not.toMatch(/--manual-excerpt-body-max-height:\s*40vh\b/)

    const vue = readFileSync(modalVuePath, 'utf8')
    expect(vue).not.toMatch(/manual-excerpt-float-label/)
    expect(vue).not.toMatch(/manual-excerpt-body-shell/)
    expect(vue).not.toMatch(/manual-excerpt-note-wrap/)
    expect(vue).not.toMatch(/manual-excerpt-sub-cue/)
    expect(vue).not.toMatch(/40vh/)
  })

  it('token 正本参数搬运：暖纸卡片几何 + 118px/214px + 3px 轨 + 透明输入包裹层去白底', () => {
    const brand = readFileSync(brandCssPath, 'utf8')
    expect(brand).toMatch(/--app-modal-width-lg:\s*30\.1875rem/)
    expect(brand).toMatch(/--app-modal-max-height-lg:\s*92vh/)
    expect(brand).toMatch(/--manual-excerpt-body-min-height:\s*118px/)
    expect(brand).toMatch(/--manual-excerpt-body-max-height:\s*214px/)
    expect(brand).toMatch(/--manual-excerpt-rail-width:\s*3px/)
    expect(brand).toMatch(/--manual-excerpt-brow-min-height:\s*36px/)
    expect(brand).toMatch(/--manual-excerpt-title-input-height:\s*26px/)
    expect(brand).toMatch(/--manual-excerpt-foot-note-height:\s*36px/)
    expect(brand).toMatch(/--manual-excerpt-foot-source-height:\s*34px/)
    expect(brand).toMatch(/--manual-excerpt-foot-input-height:\s*28px/)
    expect(brand).toMatch(/--manual-excerpt-gen-btn-width:\s*82px/)
    expect(brand).toMatch(/--manual-excerpt-gen-btn-width-narrow:\s*76px/)

    const vue = readFileSync(modalVuePath, 'utf8')
    // 关键：--app-input-bg: transparent 必须挂在父级原生 DOM 节点，避免多根 AppInput 漏继承导致白底
    expect(vue).toMatch(/\.manual-excerpt-card-brow\s*\{[\s\S]*?--app-input-bg:\s*transparent/)
    expect(vue).toMatch(/\.manual-excerpt-foot-row\s*\{[\s\S]*?--app-input-bg:\s*transparent/)
    expect(vue).toMatch(
      /\.manual-excerpt-body-scroll\s*\{[\s\S]*?--app-textarea-bg:\s*transparent[\s\S]*?--app-textarea-font-size:\s*var\(--text-highlight-body\)/
    )
  })

  it('与列表卡 B 同语言：纸眉(标题必填)→纸心(内容必填+赭黄轨)→纸脚(单行批注+来源)、360px 窄宽、移除三句冗余文案', async () => {
    const appModal = readFileSync(appModalPath, 'utf8')
    expect(appModal).toMatch(/\.app-modal\s*\{[\s\S]*?overflow:\s*hidden/)
    expect(appModal).toMatch(
      /\.app-modal--body-hidden\s+\.app-modal__body\s*\{[\s\S]*?overflow:\s*hidden/
    )

    const vue = readFileSync(modalVuePath, 'utf8')
    expect(vue).toMatch(/size="lg"/)
    expect(vue).toMatch(/body-overflow="hidden"/)
    expect(vue).toMatch(/chrome="borderless"/)
    expect(vue).toMatch(/var\(--asset-highlight-bg\)/)
    expect(vue).toMatch(/var\(--asset-highlight-border\)/)
    expect(vue).toMatch(/var\(--asset-highlight-rail\)/)
    expect(vue).toMatch(/var\(--asset-highlight-note-bg\)/)
    expect(vue).toMatch(/@media\s*\(width\s*<=\s*420px\)/)

    // 顺序契约：纸眉标题 → 纸心必填内容 → 纸脚（批注在上、来源在下）
    const template = vue.split('<style')[0] ?? vue
    expect(template).toMatch(
      /manual-excerpt-card-brow[\s\S]*?manual-excerpt-card-core[\s\S]*?manual-excerpt-quote-rail[\s\S]*?manual-excerpt-card-foot[\s\S]*?manual-excerpt-foot-row--note[\s\S]*?manual-excerpt-foot-row--source/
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

    expect(document.body.querySelector('.manual-excerpt-paper-card')).toBeTruthy()
    expect(document.body.querySelector('.manual-excerpt-quote-rail')).toBeTruthy()
    expect(document.body.querySelector('.manual-excerpt-gen-btn')).toBeTruthy()
    // 纸眉标题 + 纸心内容 均有必填徽标
    expect(document.body.querySelectorAll('.manual-excerpt-req-pill').length).toBe(2)
    // 批注严格回归单行 input，不再是双行 textarea
    const noteEl = document.body.querySelector('#manual-excerpt-note')
    expect(noteEl?.tagName).toBe('INPUT')
    // 零旧浮动 label，零冗余引导条，常态底栏安静无文案
    expect(document.body.querySelectorAll('.manual-excerpt-float-label').length).toBe(0)
    expect(document.body.querySelector('.manual-excerpt-sub-cue')).toBeNull()
    expect(document.body.querySelector('.manual-excerpt-footer-status')?.textContent?.trim()).toBe(
      ''
    )
  })

  it('标题必有与双必填校验契约：core 必填校验与标题来源；UI 缺标题或缺内容均禁保存', async () => {
    expect(normalizeManualTextExcerpt({ text: '' })).toBeNull()
    expect(normalizeManualTextExcerpt({ text: '   \n\t  ', title: 'has title' })).toBeNull()

    const userLocked = normalizeManualTextExcerpt({
      text: '第一行正文',
      title: '手填标题优先',
      titleSource: 'user'
    })
    expect(userLocked?.title).toBe('手填标题优先')
    expect(userLocked?.titleSource).toBe('user')

    const llmGenerated = normalizeManualTextExcerpt({
      text: '第一行正文',
      title: 'AI 生成标题',
      titleSource: 'llm'
    })
    expect(llmGenerated?.title).toBe('AI 生成标题')
    expect(llmGenerated?.titleSource).toBe('llm')

    // 后端兜底：即使旧调用方未传标题，仍 derived 首句兜底不留空
    const derived = normalizeManualTextExcerpt({ text: '第一行即兜底标题\n第二行补充' })
    expect(derived?.title).toBe('第一行即兜底标题')
    expect(derived?.titleSource).toBe('derived')

    // UI 双必填校验：仅填内容不填标题 → 存好仍禁用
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

    const body = document.body.querySelector('#manual-excerpt-body') as HTMLTextAreaElement
    body.value = '有内容但还没写标题'
    body.dispatchEvent(new Event('input', { bubbles: true }))
    await nextTick()

    const saveBtn = [...document.body.querySelectorAll('button')].find(
      b => b.textContent?.trim() === 'manual_excerpt_save'
    ) as HTMLButtonElement | undefined
    expect(saveBtn?.disabled).toBe(true)
  })
})
