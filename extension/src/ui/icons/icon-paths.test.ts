import { describe, expect, it } from 'vitest'

import {
  APP_ICON_LUCIDE_SOURCE,
  APP_ICON_NAMES,
  getAppIconNodes,
  getAppIconViewBox
} from './icon-paths'

describe('icon-paths', () => {
  it('每个登记名都有非空 Lucide 节点', () => {
    for (const name of APP_ICON_NAMES) {
      const nodes = getAppIconNodes(name)
      expect(nodes.length).toBeGreaterThan(0)
      expect(APP_ICON_LUCIDE_SOURCE[name].length).toBeGreaterThan(0)
      for (const [tag, attrs] of nodes) {
        expect(typeof tag).toBe('string')
        expect(tag.length).toBeGreaterThan(0)
        expect(attrs).toBeTypeOf('object')
      }
    }
  })

  it('统一 24×24 viewBox', () => {
    expect(getAppIconViewBox('stacks')).toBe('0 0 24 24')
    expect(getAppIconViewBox('settings')).toBe('0 0 24 24')
  })

  it('设置左栏导航图标登记完整（含提醒 bell）', () => {
    const settingsNavIcons = [
      'gauge',
      'sparkles',
      'keyboard',
      'shield',
      'database',
      'bell'
    ] as const
    for (const name of settingsNavIcons) {
      expect(APP_ICON_NAMES).toContain(name)
      expect(getAppIconNodes(name).length).toBeGreaterThan(0)
      expect(APP_ICON_LUCIDE_SOURCE[name]).toBeTruthy()
    }
    expect(APP_ICON_LUCIDE_SOURCE.gauge).toBe('Gauge')
    expect(APP_ICON_LUCIDE_SOURCE.sparkles).toBe('Sparkles')
    expect(APP_ICON_LUCIDE_SOURCE.keyboard).toBe('Keyboard')
    expect(APP_ICON_LUCIDE_SOURCE.shield).toBe('Shield')
    expect(APP_ICON_LUCIDE_SOURCE.database).toBe('Database')
    expect(APP_ICON_LUCIDE_SOURCE.bell).toBe('Bell')
  })

  it('Markdown 视图切换图标 eye / code 与导入 file_input 登记完整', () => {
    expect(APP_ICON_NAMES).toContain('eye')
    expect(APP_ICON_NAMES).toContain('code')
    expect(APP_ICON_NAMES).toContain('file_input')
    expect(APP_ICON_LUCIDE_SOURCE.eye).toBe('Eye')
    expect(APP_ICON_LUCIDE_SOURCE.code).toBe('Code')
    expect(APP_ICON_LUCIDE_SOURCE.file_input).toBe('FileInput')
    expect(getAppIconNodes('eye').length).toBeGreaterThan(0)
    expect(getAppIconNodes('code').length).toBeGreaterThan(0)
    expect(getAppIconNodes('file_input').length).toBeGreaterThan(0)
  })
})
