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

import AppInlineEditable from '@/ui/AppInlineEditable.vue'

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
  })

  function mountHarness(
    options: {
      initial?: string
      multiline?: boolean
      align?: 'start' | 'end'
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
          :clearable="clearable"
          clear-label="清空"
          aria-label="编辑标题"
          display-test-id="inline-trigger"
          editor-test-id="inline-editor"
          error-test-id="inline-error"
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
    const floatErr = h.root.querySelector('[data-testid="inline-error"]')
    expect(floatErr?.textContent).toContain('保存失败，请重试')
    expect(floatErr?.classList.contains('app-inline-editable__error-float')).toBe(true)
  })

  it('纯 CSS 铁律与零布局位移契约', () => {
    // 禁 JS hover / 样式交互
    expect(VUE_SOURCE).not.toMatch(/mouseenter|mouseleave|mouseover|mouseout|getBoundingClientRect/)
    // 纯 CSS cursor: text + hover 淡背景 + 右上角铅笔 opacity 0->1
    expect(CSS_SOURCE).toContain('cursor: text')
    expect(CSS_SOURCE).toMatch(/\.app-inline-editable__trigger:hover:not\(:disabled\)/)
    expect(CSS_SOURCE).toMatch(
      /\.app-inline-editable__pencil\s*\{[\s\S]*?position:\s*absolute[\s\S]*?opacity:\s*0/
    )
    expect(CSS_SOURCE).toMatch(
      /\.app-inline-editable__trigger:hover:not\(:disabled\)\s+\.app-inline-editable__pencil[\s\S]*?opacity:\s*1/
    )
    // 禁 hover 位移/缩放/旋转（去除注释后校验实际样式规则）
    const cssRulesOnly = CSS_SOURCE.replace(/\/\*[\s\S]*?\*\//g, '')
    expect(cssRulesOnly).not.toMatch(/translate|scale\(|rotate\(/)
    // 展示态预留 1px transparent 边 + 浮文纯 CSS Anchor Positioning 不占文档流
    expect(CSS_SOURCE).toContain('border: 1px solid transparent')
    expect(CSS_SOURCE).toContain('anchor-name: --inline-edit-anchor')
    expect(CSS_SOURCE).toContain('position-anchor: --inline-edit-anchor')
    expect(CSS_SOURCE).toContain('position-try-fallbacks: flip-block')
  })
})
