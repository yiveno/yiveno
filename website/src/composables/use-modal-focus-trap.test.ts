/**
 * 官网 Modal 焦点陷阱源码契约（UIUX-21）。
 * website vitest 无 DOM 环境；行为断言见同文件实现 + Account 接线测试。
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const source = readFileSync(resolve(import.meta.dirname, 'use-modal-focus-trap.ts'), 'utf8')

describe('use-modal-focus-trap（UIUX-21）', () => {
  it('导出 bind/Tab 循环/还原焦点 API', () => {
    expect(source).toContain('export function bindModalFocusTrap')
    expect(source).toContain('export function handleTabTrap')
    expect(source).toContain('export function restoreFocus')
    expect(source).toContain("event.key !== 'Tab'")
    expect(source).toContain('previousFocusStack')
    expect(source).toContain('focusFirstElement(container)')
  })
})
