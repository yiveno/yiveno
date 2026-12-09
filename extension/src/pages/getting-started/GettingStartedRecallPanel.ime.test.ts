/**
 * GS RecallPanel：Enter 提交须走 IME 守卫（AUD-16）。
 */
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { describe, expect, it } from 'vitest'

const panelPath = join(dirname(fileURLToPath(import.meta.url)), 'GettingStartedRecallPanel.vue')
const excerptsPath = join(
  dirname(fileURLToPath(import.meta.url)),
  'GettingStartedExcerptsPanel.vue'
)

describe('GettingStartedRecallPanel IME / 防连点（AUD-16）', () => {
  const panelSource = readFileSync(panelPath, 'utf8')
  const excerptsSource = readFileSync(excerptsPath, 'utf8')

  it('keydown 使用 shouldSubmitGsComposerOnEnter（组字中不提交）', () => {
    expect(panelSource).toContain('shouldSubmitGsComposerOnEnter')
    expect(panelSource).toMatch(
      /function handleKeydown[\s\S]*?shouldSubmitGsComposerOnEnter\(event\)/
    )
  })

  it('摘录 Try it 有 trySidePanelBusy 防重复并传到面板', () => {
    expect(excerptsSource).toContain('trySidePanelBusy')
    expect(excerptsSource).toMatch(/if \(!trimmed \|\| trySidePanelBusy\.value\)/)
    expect(excerptsSource).toContain(':try-side-panel-busy="trySidePanelBusy"')
    expect(panelSource).toContain('trySidePanelBusy')
    expect(panelSource).toMatch(/:busy="trySidePanelBusy"/)
  })
})
