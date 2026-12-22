/**
 * 理解回声纠错芯片高度与菜单键盘（UIUX-26 · chip 双层克制）。
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const echoSource = readFileSync(resolve(import.meta.dirname, 'RecallUnderstandingEcho.vue'), 'utf8')
const convSource = readFileSync(resolve(import.meta.dirname, 'RecallConversation.vue'), 'utf8')

describe('理解回声纠错菜单 a11y（UIUX-26）', () => {
  it('三态 chip 最小高 ≥24px；内容词 × / 可换槽 / 只读分 class', () => {
    expect(echoSource).toContain('assistant-turn-echo-chip--term')
    expect(echoSource).toContain('assistant-turn-echo-chip--slot')
    expect(echoSource).toContain('assistant-turn-echo-chip--meta')
    expect(echoSource).toMatch(/min-height:\s*24px/)
    expect(echoSource).toContain('assistant-turn-echo-chip__exclude')
    expect(echoSource).not.toContain('assistant-turn-echo-term-exclude')
  })

  it('菜单 popover=auto + popovertarget + 唯一锚；Escape/选中回焦；光驱退不抢焦；方向键 roving', () => {
    expect(echoSource).toContain('popover="auto"')
    expect(echoSource).toContain('popovertarget')
    expect(echoSource).toContain('echoAnchorName')
    expect(echoSource).toContain('onEchoMenuKeyDown')
    expect(echoSource).toContain("event.key === 'Escape'")
    expect(echoSource).toContain('closeEchoMenu({ restoreFocus: true })')
    expect(echoSource).toContain('focusEchoMenuItem(0)')
    expect(echoSource).toContain("event.key === 'ArrowDown'")
    expect(echoSource).toContain("event.key === 'ArrowUp'")
    expect(echoSource).toContain('echoMenuTriggerEl')
    expect(echoSource).toContain('position-try-fallbacks: flip-block, flip-inline')
    // toggle 关闭分支只清状态，不无条件 trigger.focus（对齐 AppMenuButton）
    expect(echoSource).toMatch(
      /if \(openEchoMenuKey\.value !== key\) return\s+openEchoMenuKey\.value = null\s+echoMenuTriggerEl\.value = null/
    )
    expect(echoSource).not.toMatch(
      /if \(openEchoMenuKey\.value !== key\) return[\s\S]{0,120}?trigger\?\.focus\(\)/
    )
    expect(echoSource).not.toContain('onDocumentPointerDown')
    expect(echoSource).not.toContain('onEchoMenuDocumentKeyDown')
    expect(echoSource).not.toContain('toggleEchoMenu')
  })

  it('内容词排除立刻 emit；已排除行无空挂载 + undo 还原（非 ×）', () => {
    expect(echoSource).toContain("emit('excludeUnderstandingTerm'")
    expect(echoSource).toContain("emit('restoreExcludedTerm'")
    expect(echoSource).toContain('assistant-turn-excluded')
    expect(echoSource).toContain('popup_recall_echo_drop_term')
    expect(echoSource).toContain('name="undo"')
    expect(echoSource).not.toContain('synthesizeEchoContentTermExcludeClue')
    expect(convSource).toContain('RecallUnderstandingEcho')
    expect(convSource).toContain('hasExcludedEcho(turn)')
  })

  it('可交互 chip 焦点态不另画 outline 焦点框', () => {
    expect(echoSource).toMatch(
      /\.assistant-turn-echo-chip--slot:hover[\s\S]*?\.assistant-turn-echo-chip--slot:focus-visible[\s\S]*?outline:\s*none/
    )
    expect(echoSource).toMatch(
      /\.assistant-turn-echo-chip__exclude:hover[\s\S]*?\.assistant-turn-echo-chip__exclude:focus-visible[\s\S]*?outline:\s*none/
    )
  })

  it('菜单未打开不可见：基座禁 display，仅 :popover-open 才 flex', () => {
    const menuBlock = echoSource.match(/\.assistant-turn-echo-menu\s*\{[^}]*\}/)?.[0]
    expect(menuBlock).toBeTruthy()
    expect(menuBlock).not.toMatch(/\bdisplay\s*:/)
    expect(echoSource).toMatch(
      /\.assistant-turn-echo-menu:popover-open\s*\{[\s\S]*?display:\s*flex/
    )
    // 本组件唯一 popover 面 = 纠错菜单（无第二套浮层漏写 display）
    expect(echoSource.match(/popover="/g)?.length).toBe(1)
  })
})
