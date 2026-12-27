import { readdirSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { describe, expect, it } from 'vitest'

const dir = dirname(fileURLToPath(import.meta.url))
/** 垂直切片后实现散落各域文件；契约扫整目录实现源（不含 *.test.ts） */
const mainSource = readdirSync(dir)
  .filter(f => f.endsWith('.ts') && !f.endsWith('.test.ts'))
  .map(f => readFileSync(join(dir, f), 'utf8'))
  .join('\n')
/** 组件 CSS 已迁出 .css；契约断言读组件文件 + TS 装配文件 */
const stylesSource = [
  readFileSync(join(dir, 'selection-toolbar-component.css'), 'utf8'),
  readFileSync(join(dir, 'selection-toolbar-shadow-styles.ts'), 'utf8')
].join('\n')

describe('selection-toolbar Batch E 契约', () => {
  it('框选确认有 aria-label、可见取消，打开时选区停在开头不滚到底', () => {
    expect(mainSource).toContain("safeT('region_capture_confirm_aria')")
    expect(mainSource).toContain('regionConfirmCancelButton')
    expect(mainSource).toContain('regionConfirmInput!.setSelectionRange(0, 0)')
    expect(mainSource).toContain('regionConfirmInput!.scrollTop = 0')
    expect(mainSource).not.toMatch(
      /regionConfirmInput(?:!)?\.setSelectionRange\(\s*len\s*,\s*len\s*\)/
    )
  })

  it('回响计时支持暂停续跑；附注 Escape 完整收起并还原选区', () => {
    expect(mainSource).toContain('pauseEchoCollapseTimer')
    expect(mainSource).toContain('resumeEchoCollapseTimer')
    expect(mainSource).toContain('armEchoCollapseTimer(ECHO_AUTO_COLLAPSE_MS)')
    expect(mainSource).toContain('dismissNotePanelOnEscape')
    expect(mainSource).toContain('restorePendingSelectionRangeBestEffort')
    expect(mainSource).toContain('joinToolbarAriaLabels')
  })

  it('存后浮层不再含 saved-hint/saved-recall-button；划词 findButton 仍在', () => {
    expect(mainSource).not.toContain('savedHintEl')
    expect(mainSource).not.toContain('savedRecallButton')
    expect(mainSource).not.toContain('handleSavedRecallClick')
    expect(mainSource).not.toContain('lastSavedSelectionText')
    expect(mainSource).not.toContain('hideTryRecall')
    expect(mainSource).not.toContain('saved-hint')
    expect(mainSource).not.toContain('saved-recall-button')
    expect(stylesSource).not.toContain('.saved-hint')
    expect(stylesSource).not.toContain('.saved-recall-button')
    expect(mainSource).toContain('findButton')
    expect(mainSource).toContain("safeT('selection_toolbar_try_recall')")
    expect(mainSource).toContain('handleFindWithSelectionClick')
    expect(mainSource).toContain('recordSelectionFindClickedViaBackground')
  })

  it('四态：普通存无面板；回响命中开卡；框选缩略图+撤销；无定高空白占位', () => {
    // 否定：旧预览路径已拆除；DEF-26：无恒在 echo 定高；thumb-slot 仍在（非旧 echo-slot 常量）
    expect(mainSource).not.toContain('savedPreviewEl')
    expect(mainSource).not.toContain('saved-preview')
    expect(mainSource).not.toContain('buildCaptureSavedPreview')
    expect(mainSource).not.toContain('savedEchoSlot')
    expect(mainSource).not.toContain('saved-echo-slot')
    expect(mainSource).not.toContain('ECHO_SLOT_MIN_HEIGHT_PX')
    expect(stylesSource).not.toContain('.saved-preview')
    expect(stylesSource).not.toContain('.saved-echo-slot')
    expect(stylesSource).not.toContain('ECHO_SLOT_MIN_HEIGHT_PX')
    expect(stylesSource).not.toMatch(/\.saved-echo\s*\{[^}]*min-height\s*:/s)
    expect(mainSource).toContain('saved-region-thumb-slot')
    expect(mainSource).toContain('region-confirm-thumb-slot')

    // 划选：入账仪式；框选：状态条 + 卡片 openSavedCardPanel
    expect(mainSource).toContain('savedFeedbackWindowOpen = true')
    expect(mainSource).toContain('getHighlightSaveRitualController')
    expect(mainSource).toContain('if (regionPreviewDataUrl || undoItemId)')
    expect(mainSource).toContain('openSavedCardPanel({')
    expect(mainSource).toContain('scheduleHideToolbar(SAVED_FEEDBACK_HIDE_MS)')
    // 划选成功路径禁旧 status 保存 toast
    expect(mainSource).toContain('useRitual')
    expect(mainSource).toMatch(/useRitual[\s\S]*?ritual\.play\(/)
    // AUD-13：已保存面板 pointerenter/focusin 停表 + remainingMs 续计
    expect(mainSource).toContain('pauseHideTimer')
    expect(mainSource).toContain('resumeHideTimer')
    expect(mainSource).toMatch(
      /savedFeedbackPanel\.addEventListener\(\s*'pointerenter',\s*fns\.pauseHideTimer as EventListener/
    )
    expect(mainSource).toContain(
      "savedFeedbackPanel.addEventListener('focusin', fns.pauseHideTimer as EventListener)"
    )

    // 回响命中：开卡 + 顺延工具条；暂停清 hideTimer
    expect(mainSource).toContain("savedFeedbackPanel.classList.add('is-open')")
    expect(mainSource).toContain('toolbarHideDelayAfterEchoMs')
    expect(mainSource).toContain('savedWindowOpen: toolbarState.savedFeedbackWindowOpen')
    expect(mainSource).toMatch(/armEchoCollapseTimer[\s\S]*?hideToolbar\(\)/)
    expect(mainSource).toMatch(/function pauseEchoCollapseTimer[\s\S]*?clearHideTimer\(\)/)

    // 框选：缩略图 + 撤销仍在卡片容器
    expect(mainSource).toContain('saved-region-thumb')
    expect(mainSource).toContain('saved-undo-button')
    expect(mainSource).toContain('handleRegionCaptureUndo')

    // DEF-26：空态 is-slot-empty → display:none 零占高；禁用打穿 .is-hidden
    expect(stylesSource).toMatch(/\.saved-echo\.is-slot-empty\s*\{[\s\S]*?display:\s*none/s)
    expect(stylesSource).not.toMatch(
      /\.saved-echo\.is-slot-empty\s*\{[\s\S]*?visibility:\s*hidden/s
    )
    expect(stylesSource).not.toMatch(
      /\.saved-echo\.is-hidden\s*\{[\s\S]*?display:\s*grid\s*!important/s
    )
    expect(mainSource).toContain('is-slot-empty')
    expect(mainSource).toContain("className = 'saved-echo is-slot-empty'")
  })
})
