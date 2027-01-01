/**
 * 侧边面板排版 / 修正批源码契约。
 */
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { describe, expect, it } from 'vitest'

const dir = dirname(fileURLToPath(import.meta.url))
const sidePanelSource = readFileSync(join(dir, 'SidePanel.vue'), 'utf8')
const shellCssSource = readFileSync(join(dir, 'sidepanel-shell.css'), 'utf8')
const portraitPanelSource = readFileSync(join(dir, 'components/PortraitPanel.vue'), 'utf8')
const conversationSource = readFileSync(join(dir, 'components/RecallConversation.vue'), 'utf8')
const pageContextSource = readFileSync(
  join(dir, 'components/RecallPageContextControls.vue'),
  'utf8'
)
const headerSource = readFileSync(join(dir, '../../ui/AppPageHeader.vue'), 'utf8')
const explainSource = readFileSync(join(dir, '../../core/recall/explain-recall-match.ts'), 'utf8')

describe('Side Panel 排版批契约', () => {
  it('PortraitPanel 已去掉与顶栏设置图标重复的「去设置管理」', () => {
    expect(portraitPanelSource).not.toContain('settings_personalization_manage_link')
    expect(portraitPanelSource).not.toContain('portrait_manage_personalization')
    expect(portraitPanelSource).not.toContain('focusOrOpenSettingsTab')
    expect(portraitPanelSource).toContain('portrait_entry_open')
  })

  it('顶栏工具行 gap 收紧 + 次行 text 钮压高（CSS 变量接口，禁 :deep）', () => {
    expect(shellCssSource).toMatch(/--app-page-header-nav-gap:\s*var\(--space-2xs\)/)
    expect(shellCssSource).toMatch(/--app-button-text-min-height:\s*32px/)
    expect(sidePanelSource).not.toMatch(/:deep\(\.app-page-header__nav\)/)
    expect(sidePanelSource).not.toMatch(/:deep\(\.app-button--text\)/)
    expect(headerSource).toMatch(/gap:\s*var\(--app-page-header-nav-gap,\s*var\(--space-2xs\)\)/)
    expect(shellCssSource).toMatch(/\.recall-header\s*\{[^}]*margin-bottom:\s*var\(--space-xs\)/)
  })
})

describe('Side Panel 修正批契约（Gemini 看图校准）', () => {
  it('P1：Explain 未映射字段过滤，outcomePair 有语义键', () => {
    expect(explainSource).toContain('filterExplainableMatchedFields')
    expect(explainSource).toContain("outcomePair: 'explain_field_outcome_pair'")
    expect(explainSource).toMatch(
      /getRecallMatchFieldLabel[\s\S]*?return key \? translate\(key\) : null/
    )
    // 禁止把内部字段名当兜底文案
    expect(explainSource).not.toMatch(/return key \? translate\(key\) : field/)
  })

  it('P2：页头身份胶囊合并头像+档位；无贴边出血', () => {
    expect(headerSource).toContain('app-page-header__identity-capsule')
    expect(headerSource).toContain('app-page-header__nav-group--ops')
    expect(headerSource).toContain('app-page-header__nav-group--pages')
    expect(headerSource).toContain('embedded')
    expect(headerSource).not.toContain('app-header-edge-bleed')
    expect(headerSource).not.toContain('app-page-header__identity-chip')
    expect(sidePanelSource).not.toContain('--app-header-edge-bleed')
  })

  it('P3：composer 页上下文用 sliders，非 settings 齿轮', () => {
    expect(pageContextSource).toContain('sliders_horizontal')
    expect(pageContextSource).not.toMatch(/<AppIcon name="settings"/)
  })

  it('P4：「都不是」为 AppButton text 幽灵钮，非 outlined / pill', () => {
    // 须锚定 opening tag 上的 class，避免从前一个 outlined AppButton 贪婪吞到 dismiss
    const dismissBlock = conversationSource.match(
      /<AppButton\b(?=[^>]*\bclass="assistant-turn-dismiss")[^>]*>[\s\S]*?<\/AppButton>/
    )
    expect(dismissBlock?.[0]).toBeTruthy()
    expect(dismissBlock?.[0]).toContain('variant="text"')
    expect(dismissBlock?.[0]).not.toContain('variant="outlined"')
    expect(conversationSource).not.toContain(
      '<button\n              class="assistant-turn-dismiss"'
    )
  })

  it('P5：有卡时理解成+共几条并入 assistant-turn-leading；有气泡时藏顶栏这次找', () => {
    expect(conversationSource).toContain('assistant-turn-leading')
    expect(conversationSource).toContain('RecallUnderstandingEcho')
    expect(conversationSource).toContain('variant="inline"')
    expect(sidePanelSource).toContain('showHeaderFindTitle')
    expect(sidePanelSource).toMatch(/:session-title="showHeaderFindTitle \? threadFindTitleDisplay/)
    expect(sidePanelSource).toMatch(/:session-title-label="null"/)
  })
})
