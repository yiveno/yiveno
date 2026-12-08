import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { describe, expect, it } from 'vitest'

const dir = dirname(fileURLToPath(import.meta.url))
const mainSource = readFileSync(join(dir, 'main.ts'), 'utf8')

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
})
