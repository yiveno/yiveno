/**
 * 共享内联编辑组件（AppInlineEditable + inline-editable.css）行为与纯 CSS 铁律契约测试：
 * - 点击进编辑 / 拖选防误触
 * - 失焦自动保存 / 单行 Enter（含 IME 守卫）
 * - Esc 取消恢复（抑制紧随 blur 提交）
 * - 保存失败原地红边 + 纯 CSS Anchor 浮文，内容不丢
 * - hover 淡背景 + 右上角铅笔 icon 100% 纯 CSS（零 JS mouseenter/mouseleave）
 * - 零布局位移（展示态 1px 透明边 + 共用字号/行高/内边距变量）
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

import { createApp, defineComponent, nextTick, ref, type App } from 'vue'
import { afterEach, describe, expect, it, vi } from 'vitest'

import {
  MICRO_FEEDBACK_PLACEMENTS,
  type MicroFeedbackPlacement
} from '@/core/feedback/micro-confirm'
import AppInlineEditable from '@/ui/AppInlineEditable.vue'
import { resetMicroConfirmForTests, triggerMicroConfirm } from '@/ui/use-micro-confirm'

const VUE_SOURCE = readFileSync(resolve(import.meta.dirname, 'AppInlineEditable.vue'), 'utf8')
const CSS_SOURCE = readFileSync(resolve(import.meta.dirname, 'inline-editable.css'), 'utf8')

type Mounted = { app: App; root: HTMLElement }

describe('AppInlineEditable 行为与 CSS 铁律契约', () => {
  const mounts: Mounted[] = []

  afterEach(() => {
    for (const m of mounts.splice(0)) {
      m.app.unmount()
      m.root.remove()
    }
    resetMicroConfirmForTests()
  })

  function mountHarness(
    options: {
      initial?: string
      multiline?: boolean
      align?: 'start' | 'end'
      placement?: MicroFeedbackPlacement
      confirmChannel?: string
      clearable?: boolean
      failCommit?: boolean
    } = {}
  ) {
    const value = ref(options.initial ?? '初始标题')
    const editing = ref(false)
    const draft = ref(value.value)
    const error = ref('')
    const onCommit = vi.fn(() => {
      if (options.failCommit) {
        error.value = '保存失败，请重试'
        return
      }
      value.value = draft.value
      editing.value = false
      error.value = ''
    })
    const onCancel = vi.fn(() => {
      editing.value = false
      draft.value = value.value
      error.value = ''
    })

    const Host = defineComponent({
      components: { AppInlineEditable },
      setup() {
        return {
          value,
          editing,
          draft,
          error,
          multiline: options.multiline ?? false,
          align: options.align ?? 'start',
          placement: options.placement,
          confirmChannel: options.confirmChannel,
          clearable: options.clearable ?? false,
          onStart() {
            draft.value = value.value
            error.value = ''
            editing.value = true
          },
          onDraft(v: string) {
            draft.value = v
            if (error.value) error.value = ''
          },
          onCommit,
          onCancel,
          onClear() {
            draft.value = ''
            error.value = ''
          }
        }
      },
      template: `
        <AppInlineEditable
          :display-value="value"
          :editing="editing"
          :draft="draft"
          :error="error"
          :multiline="multiline"
          :align="align"
          :placement="placement"
          :confirm-channel="confirmChannel"
          :clearable="clearable"
          clear-label="清空"
          aria-label="编辑标题"
          display-test-id="inline-trigger"
          editor-test-id="inline-editor"
          error-test-id="inline-error"
          confirm-test-id="inline-confirm"
          clear-test-id="inline-clear"
          @start="onStart"
          @update:draft="onDraft"
          @commit="onCommit"
          @cancel="onCancel"
          @clear="onClear"
        />
      `
    })

    const root = document.createElement('div')
    document.body.appendChild(root)
    const app = createApp(Host)
    app.mount(root)
    mounts.push({ app, root })
    return { root, value, editing, draft, error, onCommit, onCancel }
  }

  it('点击进编辑、失焦自动保存回展示态', async () => {
    const h = mountHarness()
    await nextTick()
    const trigger = h.root.querySelector('[data-testid="inline-trigger"]') as HTMLButtonElement
    expect(trigger).toBeTruthy()
    expect(trigger.querySelector('.app-inline-editable__pencil')).toBeTruthy()

    trigger.click()
    await nextTick()
    const input = h.root.querySelector('input') as HTMLInputElement
    expect(input).toBeTruthy()
    expect(input.value).toBe('初始标题')

    input.value = '新标题'
    input.dispatchEvent(new Event('input', { bubbles: true }))
    await nextTick()
    input.dispatchEvent(new FocusEvent('blur', { bubbles: true }))
    await nextTick()
    await nextTick()

    expect(h.onCommit).toHaveBeenCalledTimes(1)
    expect(h.editing.value).toBe(false)
    expect(h.root.querySelector('[data-testid="inline-trigger"]')?.textContent).toContain('新标题')
  })

  it('单行 Enter 触发保存；IME 组字态（isComposing / 229）不误提交', async () => {
    const h = mountHarness()
    await nextTick()
    ;(h.root.querySelector('[data-testid="inline-trigger"]') as HTMLButtonElement).click()
    await nextTick()
    const input = h.root.querySelector('input') as HTMLInputElement

    input.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Enter', isComposing: true, bubbles: true })
    )
    await nextTick()
    expect(h.onCommit).not.toHaveBeenCalled()

    input.value = '回车保存'
    input.dispatchEvent(new Event('input', { bubbles: true }))
    await nextTick()
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    await nextTick()
    expect(h.onCommit).toHaveBeenCalledTimes(1)
    expect(h.value.value).toBe('回车保存')
  })

  it('Esc 取消恢复原文，并抑制紧随 blur 提交', async () => {
    const h = mountHarness({ initial: '保持原文' })
    await nextTick()
    ;(h.root.querySelector('[data-testid="inline-trigger"]') as HTMLButtonElement).click()
    await nextTick()
    const input = h.root.querySelector('input') as HTMLInputElement
    input.value = '临时改动'
    input.dispatchEvent(new Event('input', { bubbles: true }))
    await nextTick()

    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    await nextTick()
    input.dispatchEvent(new FocusEvent('blur', { bubbles: true }))
    await nextTick()
    await nextTick()

    expect(h.onCancel).toHaveBeenCalledTimes(1)
    expect(h.onCommit).not.toHaveBeenCalled()
    expect(h.value.value).toBe('保持原文')
    expect(h.editing.value).toBe(false)
  })

  it('保存失败：原地红边（aria-invalid）+ 浮文提示，草稿不丢且留在编辑态', async () => {
    const h = mountHarness({ initial: '旧值', failCommit: true })
    await nextTick()
    ;(h.root.querySelector('[data-testid="inline-trigger"]') as HTMLButtonElement).click()
    await nextTick()
    const input = h.root.querySelector('input') as HTMLInputElement
    input.value = '待保留草稿'
    input.dispatchEvent(new Event('input', { bubbles: true }))
    await nextTick()
    input.dispatchEvent(new FocusEvent('blur', { bubbles: true }))
    await nextTick()
    await nextTick()

    expect(h.editing.value).toBe(true)
    expect(input.value).toBe('待保留草稿')
    expect(input.getAttribute('aria-invalid')).toBe('true')
    const floatErr = h.root.querySelector<HTMLElement>('[data-testid="inline-error"]')
    expect(floatErr?.textContent).toContain('保存失败，请重试')
    expect(floatErr?.classList.contains('app-inline-editable__error-float')).toBe(true)
    expect(floatErr?.getAttribute('data-placement')).toBe('top')
    expect(floatErr?.style.left).toBe('')
    expect(floatErr?.style.top).toBe('')
  })

  it('微反馈浮文支持默认 top 与 bottom / right 方向，且内置成功微确认锚定本体无内联像素', async () => {
    const hTop = mountHarness({ confirmChannel: 'inline:test-top' })
    const hBottom = mountHarness({
      placement: 'bottom',
      confirmChannel: 'inline:test-bottom',
      failCommit: true
    })
    const hRight = mountHarness({
      placement: 'right',
      confirmChannel: 'inline:test-right',
      failCommit: true
    })
    await nextTick()

    triggerMicroConfirm('inline:test-top', 'success', { label: '已保存', labelIcon: 'check' })
    triggerMicroConfirm('inline:test-bottom', 'success', { label: '已保存', labelIcon: 'check' })
    triggerMicroConfirm('inline:test-right', 'success', { label: '已保存', labelIcon: 'check' })
    await nextTick()

    const topConfirm = hTop.root.querySelector<HTMLElement>('[data-testid="inline-confirm"]')
    expect(topConfirm).toBeTruthy()
    expect(topConfirm!.getAttribute('data-placement')).toBe('top')
    expect(topConfirm!.getAttribute('data-mc-label-state')).toBe('success')
    expect(topConfirm!.textContent?.trim()).toBe('已保存')
    expect(topConfirm!.style.left).toBe('')
    expect(topConfirm!.style.top).toBe('')
    expect(topConfirm!.closest('.app-inline-editable')).toBeTruthy()

    const bottomConfirm = hBottom.root.querySelector<HTMLElement>('[data-testid="inline-confirm"]')
    expect(bottomConfirm?.getAttribute('data-placement')).toBe('bottom')
    expect(bottomConfirm?.style.left).toBe('')
    expect(bottomConfirm?.style.top).toBe('')

    const rightConfirm = hRight.root.querySelector<HTMLElement>('[data-testid="inline-confirm"]')
    expect(rightConfirm?.getAttribute('data-placement')).toBe('right')
    expect(rightConfirm?.style.left).toBe('')
    expect(rightConfirm?.style.top).toBe('')

    ;(hBottom.root.querySelector('[data-testid="inline-trigger"]') as HTMLButtonElement).click()
    await nextTick()
    const bottomInput = hBottom.root.querySelector('input') as HTMLInputElement
    bottomInput.dispatchEvent(new FocusEvent('blur', { bubbles: true }))
    await nextTick()
    await nextTick()
    const bottomErr = hBottom.root.querySelector<HTMLElement>('[data-testid="inline-error"]')
    expect(bottomErr?.getAttribute('data-placement')).toBe('bottom')
    expect(bottomErr?.style.left).toBe('')
    expect(bottomErr?.style.top).toBe('')

    ;(hRight.root.querySelector('[data-testid="inline-trigger"]') as HTMLButtonElement).click()
    await nextTick()
    const rightInput = hRight.root.querySelector('input') as HTMLInputElement
    rightInput.dispatchEvent(new FocusEvent('blur', { bubbles: true }))
    await nextTick()
    await nextTick()
    const rightErr = hRight.root.querySelector<HTMLElement>('[data-testid="inline-error"]')
    expect(rightErr?.getAttribute('data-placement')).toBe('right')
    expect(rightErr?.style.left).toBe('')
    expect(rightErr?.style.top).toBe('')
  })

  it('纯 CSS 铁律、12 方向 placement 与近顶自动翻转契约', () => {
    expect(VUE_SOURCE).not.toMatch(
      /mouseenter|mouseleave|mouseover|mouseout|getBoundingClientRect|offsetWidth|offsetHeight/
    )
    expect(CSS_SOURCE).toContain('cursor: text')
    expect(CSS_SOURCE).toMatch(/\.app-inline-editable__trigger:hover:not\(:disabled\)/)
    expect(CSS_SOURCE).toMatch(
      /\.app-inline-editable__pencil\s*\{[\s\S]*?position:\s*absolute[\s\S]*?opacity:\s*0/
    )
    expect(CSS_SOURCE).toMatch(
      /\.app-inline-editable__trigger:hover:not\(:disabled\)\s+\.app-inline-editable__pencil[\s\S]*?opacity:\s*1/
    )
    const cssRulesOnly = CSS_SOURCE.replace(/\/\*[\s\S]*?\*\//g, '')
    const interactiveBlocks =
      cssRulesOnly.match(/[^}]*:(?:hover|focus(?:-visible)?|active)[^{]*\{[^}]*\}/g) ?? []
    for (const block of interactiveBlocks) {
      expect(block).not.toMatch(/translate|scale\(|rotate\(/)
    }
    expect(CSS_SOURCE).toContain('border: 1px solid transparent')
    expect(CSS_SOURCE).toMatch(
      /\.app-inline-editable\s*\{[\s\S]*?anchor-name:\s*--inline-edit-anchor/
    )
    expect(CSS_SOURCE).toMatch(
      /\.app-inline-editable\s*\{[\s\S]*?anchor-scope:\s*--inline-edit-anchor/
    )
    expect(CSS_SOURCE).toContain('position-anchor: --inline-edit-anchor')
    expect(CSS_SOURCE).toContain('position-try-fallbacks: flip-block')
    expect(CSS_SOURCE).toContain('position-try-fallbacks: flip-inline')
    for (const dir of MICRO_FEEDBACK_PLACEMENTS) {
      if (dir === 'top') continue
      expect(CSS_SOURCE, `缺少 placement=${dir}`).toContain(
        `.app-inline-editable__float[data-placement='${dir}']`
      )
    }
  })
})
