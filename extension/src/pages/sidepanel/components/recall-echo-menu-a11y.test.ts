/**
 * 理解回声纠错芯片高度与菜单键盘（UIUX-26）。
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const source = readFileSync(resolve(import.meta.dirname, 'RecallConversation.vue'), 'utf8')

describe('理解回声纠错菜单 a11y（UIUX-26）', () => {
  it('可纠芯片点击高度 ≥24px', () => {
    const chipBlock = source.match(/\.assistant-turn-echo-chip--correctable\s*\{[\s\S]*?\}/)?.[0]
    expect(chipBlock).toBeTruthy()
    expect(chipBlock).toContain('min-height: 24px')
  })

  it('菜单支持 Escape 关闭并还原焦点；打开时焦点进入菜单；方向键可达', () => {
    expect(source).toContain('onEchoMenuDocumentKeyDown')
    expect(source).toContain("event.key === 'Escape'")
    expect(source).toContain('closeEchoMenu({ restoreFocus: true })')
    expect(source).toContain('focusEchoMenuItem(0)')
    expect(source).toContain("event.key === 'ArrowDown'")
    expect(source).toContain("event.key === 'ArrowUp'")
    expect(source).toContain('echoMenuTriggerEl')
  })
})
