/**
 * 划重点入账仪式契约：成功 gate、失败撤回、连发、RM、旧 toast 退役。
 */
import { readdirSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { describe, expect, it } from 'vitest'

const dir = dirname(fileURLToPath(import.meta.url))
const engine = readFileSync(join(dir, 'highlight-save-ritual.ts'), 'utf8')
const styles = readFileSync(join(dir, 'highlight-save-ritual-styles.ts'), 'utf8')
const actions = readFileSync(join(dir, 'selection-toolbar-actions.ts'), 'utf8')
const panels = readFileSync(join(dir, 'selection-toolbar-render-panels.ts'), 'utf8')

const contentImplSource = readdirSync(dir)
  .filter(f => f.endsWith('.ts') && !f.endsWith('.test.ts'))
  .map(f => readFileSync(join(dir, f), 'utf8'))
  .join('\n')

const LAYOUT_ANIM_PROPS =
  /\b(?:transition|animation)\s*:[^;]*(?:\bwidth\b|\bheight\b|\btop\b|\bleft\b|\bright\b|\bbottom\b|\binset\b|\bmargin\b|\bpadding\b)/i

describe('highlight-save-ritual 契约', () => {
  it('成功 gate：持久高亮与确认 pill 等 saveResolved ∧ visualReady', () => {
    expect(engine).toContain('saveResolved')
    expect(engine).toContain('visualReady')
    expect(engine).toContain('function reportSuccess')
    expect(engine).toMatch(/if\s*\(\s*!saveResolved\s*\|\|\s*!visualReady\s*\)\s*return/)
    expect(engine).toContain('commitPersistentHighlight()')
    expect(engine).toMatch(/function reportSuccess[\s\S]*?commitPersistentHighlight\(\)/)
    expect(engine).toMatch(/params\.savePromise\.then\(/)
    expect(actions).toContain('savePromise')
    expect(actions).toContain('ritual.play(')
    expect(actions).toContain('onCommitHighlight')
    expect(actions).toContain('commitHighlightSaveRitualRange')
  })

  it('失败撤回：半途坠落 + onRevertHighlight；不演成功 pill', () => {
    expect(engine).toContain('executeMidAirDrop')
    expect(engine).toContain('flashRectsFailure')
    expect(engine).toContain('onRevertHighlight')
    expect(engine).toContain('revertHighlightSaveRitualRange')
    expect(actions).toContain('onRevertHighlight')
    expect(actions).toContain('revertHighlightSaveRitualRange')
    expect(engine).toMatch(
      /function executeMidAirDrop[\s\S]*?showPill\(params\.failMessage,\s*'danger'\)/
    )
    // 失败路径不得在 drop 前把 outcome 标 succeeded
    expect(engine).toMatch(/outcome = 'failed'/)
    expect(actions).toContain('失败视觉由仪式半途坠落承担')
  })

  it('连发：独立弧高错开、并发上限 12、确认 pill 原地刷新不叠条', () => {
    expect(engine).toContain('HIGHLIGHT_SAVE_RITUAL_MAX_ACTIVE_SLIPS = 12')
    expect(engine).toContain('(slotIndex % 3) * 9')
    expect(engine).toContain('activeSlips.size >= HIGHLIGHT_SAVE_RITUAL_MAX_ACTIVE_SLIPS')
    expect(engine).toContain('连发原地刷新：不叠条')
    expect(engine).toContain('burstCount')
    expect(actions).toContain('划选入账仪式允许多条并发')
  })

  it('RM：只变色不飞；will-change 收敛动画期；Shadow+popover+pointer-events none', () => {
    expect(engine).toContain('isReducedMotion')
    expect(engine).toContain("matchMedia('(prefers-reduced-motion: reduce)')")
    expect(engine).toMatch(/if\s*\(reduced\)\s*\{[\s\S]*?visualReady = true/)
    expect(engine).toContain('只变色不飞')
    // 完整路径才有纸条飞行；RM 分支在 flight 之前 return
    const rmBlock = engine.match(/\/\/ Reduced Motion[\s\S]*?succeed: finishSuccess/)?.[0]
    expect(rmBlock).toBeTruthy()
    expect(rmBlock).not.toContain('fx-slip-x')
    expect(engine).toContain('markAnimating')
    expect(engine).toContain("el.style.willChange = 'auto'")
    expect(engine).toContain('openContentPopoverHost')
    expect(engine).toContain("host.style.pointerEvents = 'none'")
    expect(styles).toContain('pointer-events: none')
    expect(styles).not.toMatch(LAYOUT_ANIM_PROPS)
    // 样式底不常驻 will-change（由引擎动画期挂）
    expect(styles).not.toMatch(/will-change\s*:/)
  })

  it('回响层仅命中旧重点；旧划选保存 toast 退役', () => {
    expect(engine).toContain('showAssociation')
    expect(panels).toContain('showAssociation(line)')
    expect(panels).toContain('仅命中旧重点时出现关联小字')
    // 划选仪式主路径（含 ritual.play）：禁旧 status toast
    const ritualBranch = actions.match(
      /if \(useRitual\) \{\n\s+const theme = resolveSelectionToolbarColorScheme[\s\S]*?return true\n    \}/
    )?.[0]
    expect(ritualBranch).toBeTruthy()
    expect(ritualBranch).not.toContain('showStatus(')
    expect(ritualBranch).toContain('ritual.play(')
    expect(ritualBranch).toContain('showConfirm')
    expect(ritualBranch).toContain('showFail')
    // 全 content 实现：划选成功不再依赖 status-button--saved 作为入账确认
    expect(contentImplSource).toContain('selection_toolbar_save_ritual_confirm')
    expect(contentImplSource).toContain('destroyHighlightSaveRitualController')
    // 旧划选成功 toast：仅框选/撤销残留 showStatus('saved'，不在仪式主路径
    expect(actions).toMatch(/input\.regionMode[\s\S]*?showStatus\('saved'/)
  })

  it('Custom Highlight API 持久层零 DOM 侵入', () => {
    expect(engine).toContain('CSS.highlights')
    expect(engine).toContain('HIGHLIGHT_SAVE_RITUAL_NAME')
    expect(styles).toContain('::highlight(')
    expect(engine).toContain('commitHighlightSaveRitualRange')
    expect(engine).not.toContain('<mark')
  })
})
