/**
 * Vault 手动录入弹窗契约（方案 B · 暖纸留档卡）：
 * 1) 旧四块浮动 label 表单与旧 token 清零不留双轨；
 * 2) 暖纸留档卡正本参数与列表卡 B 同语言（--highlight-paper-*、118px/214px、3px 赭黄轨、单行批注）；
 * 3) 标题必有语义（手填优先 user / AI 生成 llm / 留空或 AI 关 derived 兜底不留空）；
 * 4) 必填校验（空内容拒绝保存 + UI 存好禁用且明示原因）；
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
    expect(vue).not.toMatch(/40vh/)
  })

  it('token 正本参数搬运：暖纸卡片几何 + 118px/214px + 3px 轨 + 定宽生成钮', () => {
    const brand = readFileSync(brandCssPath, 'utf8')
    expect(brand).toMatch(/--app-modal-width-lg:\s*30\.1875rem/)
    expect(brand).toMatch(/--app-modal-max-height-lg:\s*92vh/)
    expect(brand).toMatch(/--manual-excerpt-body-min-height:\s*118px/)
    expect(brand).toMatch(/--manual-excerpt-body-max-height:\s*214px/)
    expect(brand).toMatch(/--manual-excerpt-rail-width:\s*3px/)
    expect(brand).toMatch(/--manual-excerpt-brow-min-height:\s*36px/)
    expect(brand).toMatch(/--manual-excerpt-foot-note-height:\s*36px/)
    expect(brand).toMatch(/--manual-excerpt-foot-source-height:\s*34px/)
    expect(brand).toMatch(/--manual-excerpt-gen-btn-width:\s*82px/)
    expect(brand).toMatch(/--manual-excerpt-gen-btn-width-narrow:\s*76px/)
  })

  it('与列表卡 B 同语言：暖纸语义 token、纸眉→纸心(赭黄轨)→纸脚(批注上来源下)、单行批注、360px 窄宽', async () => {
    const appModal = readFileSync(appModalPath, 'utf8')
    expect(appModal).toMatch(/\.app-modal\s*\{[\s\S]*?overflow:\s*hidden/)
    expect(appModal).toMatch(
      /\.app-modal--body-hidden\s+\.app-modal__body\s*\{[\s\S]*?overflow:\s*hidden/
    )

    const vue = readFileSync(modalVuePath, 'utf8')
    expect(vue).toMatch(/size="lg"/)
    expect(vue).toMatch(/body-overflow="hidden"/)
    expect(vue).toMatch(/chrome="borderless"/)
    expect(vue).toMatch(/var\(--highlight-paper-bg\)/)
    expect(vue).toMatch(/var\(--highlight-paper-border\)/)
    expect(vue).toMatch(/var\(--highlight-paper-rail\)/)
    expect(vue).toMatch(/var\(--highlight-paper-note-bg\)/)
    expect(vue).toMatch(/--app-textarea-min-height:\s*var\(--manual-excerpt-body-min-height\)/)
    expect(vue).toMatch(/--app-textarea-max-height:\s*var\(--manual-excerpt-body-max-height\)/)
    expect(vue).toMatch(/--app-textarea-overflow-y:\s*auto/)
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
    expect(document.body.querySelector('.manual-excerpt-req-pill')).toBeTruthy()
    expect(document.body.querySelector('.manual-excerpt-footer-reason')).toBeTruthy()
    // 批注严格回归单行 input，不再是双行 textarea
    const noteEl = document.body.querySelector('#manual-excerpt-note')
    expect(noteEl?.tagName).toBe('INPUT')
    // 零旧浮动 label
    expect(document.body.querySelectorAll('.manual-excerpt-float-label').length).toBe(0)
  })

  it('标题必有与必填校验契约：空内容拒绝保存+UI禁用明示原因；任意非空内容必得非空标题（手填优先、留空/AI关 derived 兜底）', async () => {
    // 1. 必填校验（core 层）
    expect(normalizeManualTextExcerpt({ text: '' })).toBeNull()
    expect(normalizeManualTextExcerpt({ text: '   \n\t  ', title: 'has title' })).toBeNull()

    // 2. 标题必有（留空 / AI 关 → derived 首句兜底不留空；手填优先 user；AI 生成 llm）
    const derived = normalizeManualTextExcerpt({ text: '第一行即兜底标题\n第二行补充' })
    expect(derived).not.toBeNull()
    expect(derived!.title).toBe('第一行即兜底标题')
    expect(derived!.titleSource).toBe('derived')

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

    // 3. UI 必填校验：空正文时存好禁用且底栏直接可见原因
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

    const saveBtn = [...document.body.querySelectorAll('button')].find(
      b => b.textContent?.trim() === 'manual_excerpt_save'
    ) as HTMLButtonElement | undefined
    const reason = document.body.querySelector('.manual-excerpt-footer-reason')
    expect(saveBtn?.disabled).toBe(true)
    expect(reason?.getAttribute('data-tone')).toBe('blocked')
    expect(reason?.textContent).toContain('manual_excerpt_save_disabled_reason')
  })
})
