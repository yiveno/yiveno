import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { describe, expect, it } from 'vitest'

const dir = dirname(fileURLToPath(import.meta.url))
const mainSource = readFileSync(join(dir, 'main.ts'), 'utf8')
const stylesSource = readFileSync(join(dir, 'selection-toolbar-shadow-styles.ts'), 'utf8')

describe('selection-toolbar Batch E 契约', () => {
  it('框选确认有 aria-label、可见取消，打开时选区停在开头不滚到底', () => {
    expect(mainSource).toContain("safeT('region_capture_confirm_aria')")
    expect(mainSource).toContain('regionConfirmCancelButton')
    expect(mainSource).toContain('regionConfirmInput.setSelectionRange(0, 0)')
    expect(mainSource).toContain('regionConfirmInput.scrollTop = 0')
    expect(mainSource).not.toMatch(/regionConfirmInput\.setSelectionRange\(\s*len\s*,\s*len\s*\)/)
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
})
