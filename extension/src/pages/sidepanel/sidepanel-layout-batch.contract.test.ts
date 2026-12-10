/**
 * 侧边面板排版批源码契约：去重复「去设置管理」、否定反馈轻量钮、顶栏压缩。
 */
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { describe, expect, it } from 'vitest'

const dir = dirname(fileURLToPath(import.meta.url))
const sidePanelSource = readFileSync(join(dir, 'SidePanel.vue'), 'utf8')
const portraitPanelSource = readFileSync(join(dir, 'components/PortraitPanel.vue'), 'utf8')
const conversationSource = readFileSync(join(dir, 'components/RecallConversation.vue'), 'utf8')

describe('Side Panel 排版批契约', () => {
  it('P2：「都不是」为 AppButton outlined，非追问 pill / 裸文字钮', () => {
    expect(conversationSource).toMatch(
      /<AppButton[\s\S]*?variant="outlined"[\s\S]*?class="assistant-turn-dismiss"[\s\S]*?popup_dismiss_candidates/
    )
    expect(conversationSource).not.toContain(
      '<button\n              class="assistant-turn-dismiss"'
    )
    expect(conversationSource).not.toMatch(/<button[^>]*class="assistant-turn-dismiss"/)
  })

  it('P3：PortraitPanel 已去掉与顶栏设置图标重复的「去设置管理」', () => {
    expect(portraitPanelSource).not.toContain('settings_personalization_manage_link')
    expect(portraitPanelSource).not.toContain('portrait_manage_personalization')
    expect(portraitPanelSource).not.toContain('focusOrOpenSettingsTab')
    expect(portraitPanelSource).toContain('portrait_entry_open')
  })

  it('P3：顶栏工具行 gap 收紧 + 次行 text 钮压高', () => {
    expect(sidePanelSource).toContain('.recall-header-top :deep(.app-page-header__nav)')
    expect(sidePanelSource).toMatch(
      /\.recall-header-top\s+:deep\(\.app-page-header__nav\)\s*\{[^}]*gap:\s*0/
    )
    expect(sidePanelSource).toMatch(
      /\.recall-review-entry\s+:deep\(\.app-button--text\)\s*\{[^}]*min-height:\s*32px/
    )
    expect(sidePanelSource).toMatch(/\.recall-header\s*\{[^}]*margin-bottom:\s*var\(--space-xs\)/)
  })
})
