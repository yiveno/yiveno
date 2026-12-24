/**
 * 划选菜单 chrome 同源契约：注入浮层与 Settings 配置标签必须引用同一 CSS / token / 图标。
 */
import { readdirSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

import {
  getSelectionToolbarShadowStyles,
  SELECTION_TOOLBAR_CHROME_CSS,
  SELECTION_TOOLBAR_COMPONENT_CSS
} from '@/content/selection-toolbar/selection-toolbar-shadow-styles'
import {
  SELECTION_TOOLBAR_ACTION_ICONS,
  SELECTION_TOOLBAR_CHROME_CLASS_NAMES,
  SELECTION_TOOLBAR_CHROME_CONFIG_ONLY_CLASS_NAMES,
  SELECTION_TOOLBAR_CHROME_CSS_PATH,
  SELECTION_TOOLBAR_CHROME_TOKENS
} from '@/ui/selection-toolbar-chrome'

const REPO_ROOT = resolve(import.meta.dirname, '../../..')

describe('selection-toolbar-chrome 同源契约', () => {
  it('共享 CSS 含全部 chrome token 与必有类名', () => {
    for (const token of SELECTION_TOOLBAR_CHROME_TOKENS) {
      expect(SELECTION_TOOLBAR_CHROME_CSS).toContain(`var(${token})`)
    }
    for (const className of SELECTION_TOOLBAR_CHROME_CLASS_NAMES) {
      expect(SELECTION_TOOLBAR_CHROME_CSS).toContain(`.${className}`)
    }
    for (const className of SELECTION_TOOLBAR_CHROME_CONFIG_ONLY_CLASS_NAMES) {
      expect(SELECTION_TOOLBAR_CHROME_CSS).toContain(`.${className}`)
    }
  })

  it('注入 Shadow 样式拼接共享 chrome；组件 CSS 不再重复壳规则', () => {
    const shadow = getSelectionToolbarShadowStyles()
    expect(shadow).toContain(SELECTION_TOOLBAR_CHROME_CSS)
    expect(shadow).toContain('.toolbar {')
    expect(shadow).toContain('var(--surface-accent-soft)')
    expect(shadow).toContain('var(--shadow-ink-sm)')
    // 组件文件不得再定义 toolbar / divider 壳（防双源漂移）
    expect(SELECTION_TOOLBAR_COMPONENT_CSS).not.toMatch(/^\.toolbar\s*\{/m)
    expect(SELECTION_TOOLBAR_COMPONENT_CSS).not.toMatch(/^\.divider\s*\{/m)
    expect(SELECTION_TOOLBAR_COMPONENT_CSS).not.toMatch(/^\.action-button--icon\s*\{/m)
    // note-action-button 基座已并入 chrome；组件侧不得再散写同值基座
    expect(SELECTION_TOOLBAR_CHROME_CSS).toMatch(/\.note-action-button\b/)
    expect(SELECTION_TOOLBAR_COMPONENT_CSS).not.toMatch(/^\.note-action-button\s*\{/m)
  })

  it('Settings 编辑器引用共享 chrome CSS 与同源类名/图标模块', () => {
    const editorPath = resolve(
      REPO_ROOT,
      'extension/src/pages/settings/SelectionToolbarActionsEditor.vue'
    )
    const editorSrc = readFileSync(editorPath, 'utf8')
    expect(editorSrc).toContain("import '@/ui/selection-toolbar-chrome.css'")
    expect(editorSrc).toContain("from '@/ui/selection-toolbar-chrome'")
    expect(editorSrc).toContain('SELECTION_TOOLBAR_ACTION_ICONS')
    expect(editorSrc).toContain('class="toolbar')
    expect(editorSrc).toContain('action-button--labeled')
    expect(editorSrc).toContain('class="divider"')
    // 禁止在 scoped 另写近似壳（共享 CSS 经 script import；scoped 勿硬抄壳 token）
    expect(editorSrc).not.toMatch(/<style scoped>[\s\S]*--surface-accent-soft[\s\S]*<\/style>/)
    expect(editorSrc).not.toMatch(/<style scoped>[\s\S]*--radius-full[\s\S]*<\/style>/)
  })

  it('注入实现源使用同源图标映射（目录扫描；main 已薄壳）', () => {
    const dir = resolve(REPO_ROOT, 'extension/src/content/selection-toolbar')
    const implSrc = readdirSync(dir)
      .filter(f => f.endsWith('.ts') && !f.endsWith('.test.ts'))
      .map(f => readFileSync(join(dir, f), 'utf8'))
      .join('\n')
    expect(implSrc).toContain('SELECTION_TOOLBAR_ACTION_ICONS')
    expect(implSrc).toContain('SELECTION_TOOLBAR_ACTION_ICONS.save')
    expect(implSrc).toContain('SELECTION_TOOLBAR_ACTION_ICONS.find')
    expect(implSrc).toContain('SELECTION_TOOLBAR_ACTION_ICONS.note')
    expect(SELECTION_TOOLBAR_ACTION_ICONS).toEqual({
      save: 'bookmark_add',
      find: 'format_quote',
      note: 'edit_note'
    })
  })

  it('共享 CSS 路径与磁盘文件一致（防改名漏改契约）', () => {
    const onDisk = readFileSync(resolve(REPO_ROOT, SELECTION_TOOLBAR_CHROME_CSS_PATH), 'utf8')
    expect(onDisk).toBe(SELECTION_TOOLBAR_CHROME_CSS)
  })
})
