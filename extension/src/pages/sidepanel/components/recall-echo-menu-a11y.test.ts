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

  it('菜单 popover=auto + popovertarget + 唯一锚；Escape 回焦；方向键 roving', () => {
    expect(source).toContain('popover="auto"')
    expect(source).toContain('popovertarget')
    expect(source).toContain('echoAnchorName')
    expect(source).toContain('onEchoMenuKeyDown')
    expect(source).toContain("event.key === 'Escape'")
    expect(source).toContain('closeEchoMenu({ restoreFocus: true })')
    expect(source).toContain('focusEchoMenuItem(0)')
    expect(source).toContain("event.key === 'ArrowDown'")
    expect(source).toContain("event.key === 'ArrowUp'")
    expect(source).toContain('echoMenuTriggerEl')
    expect(source).not.toContain('onDocumentPointerDown')
    expect(source).not.toContain('onEchoMenuDocumentKeyDown')
    expect(source).not.toContain('toggleEchoMenu')
  })
})
