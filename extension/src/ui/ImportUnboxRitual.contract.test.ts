/**
 * 导入拆箱上架契约：结果先行、无进度条、失败 0 无入口、RM 直达、撤销中途、复用 parcel token。
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

import { describe, expect, it } from 'vitest'

const vue = readFileSync(resolve(import.meta.dirname, 'ImportUnboxRitual.vue'), 'utf8')
const play = readFileSync(resolve(import.meta.dirname, 'import-unbox-ritual-play.ts'), 'utf8')
const meta = readFileSync(resolve(import.meta.dirname, 'import-unbox-ritual-meta.ts'), 'utf8')
const modal = readFileSync(
  resolve(import.meta.dirname, '../pages/vault/ImportHighlightsModal.vue'),
  'utf8'
)
const parcelCss = readFileSync(
  resolve(import.meta.dirname, '../../../packages/design-tokens/css/parcel.css'),
  'utf8'
)

const LAYOUT_ANIM_PROPS =
  /\b(?:transition|animation)\s*:[^;]*(?:\bwidth\b|\bheight\b|\btop\b|\bleft\b|\bright\b|\bbottom\b|\binset\b|\bmargin\b|\bpadding\b)/i

describe('ImportUnboxRitual 契约', () => {
  it('弹窗内完成态接入；无新 dialog 表面', () => {
    expect(modal).toContain('ImportUnboxRitual')
    expect(modal).toContain(':undone="undoPerformed"')
    expect(vue).not.toContain('<dialog')
    expect(vue).toContain('data-testid="import-unbox-ritual"')
    expect(vue).toContain('data-testid="import-unbox-ritual-stage"')
    expect(vue).toContain('data-testid="import-unbox-ritual-count"')
    expect(vue).toContain('data-testid="import-unbox-ritual-undo"')
    expect(vue).toContain('data-testid="import-unbox-ritual-fail"')
    expect(vue).toContain('data-testid="import-unbox-ritual-skip"')
  })

  it('结果先行：计数 / 失败 / 撤销 t=0 可点不置灰', () => {
    expect(vue).toContain('import-unbox-ritual-count')
    expect(vue).toContain('import-unbox-ritual-undo')
    expect(vue).toContain('enterUndoneVisual()')
    expect(vue).toContain("emit('undo')")
    expect(vue).not.toMatch(/import-unbox-ritual-undo[^>]*(?:disabled|:disabled)/)
    expect(vue).not.toMatch(/import-unbox-ritual-count[^>]*(?:disabled|:disabled)/)
    expect(vue).toContain('v-if="hasFailures"')
    expect(vue).toContain('hasFailures = computed(() => props.failedCount > 0')
  })

  it('无 progressbar / 百分比进度；文案不写全部完成', () => {
    expect(vue).not.toMatch(/role=["']progressbar["']/)
    expect(vue).not.toMatch(/progress(?:Percent|Ratio)|percentComplete/i)
    expect(vue).not.toContain('全部完成')
    expect(vue).not.toContain('all complete')
    expect(vue).not.toContain('All done')
    expect(vue).toContain('statusShelved')
    expect(vue).toContain('shelvedCount')
  })

  it('RM 直达完成态；跳过按钮+点舞台；撤销中途生效', () => {
    expect(vue).toContain('prefersReducedMotion()')
    expect(vue).toMatch(/prefersReducedMotion\(\)[\s\S]{0,80}applySettled/)
    expect(vue).toContain('handleSkip')
    expect(vue).toContain('onStageClick')
    expect(vue).toContain('enterUndoneVisual')
    expect(play).toContain('playImportUnboxUndoRetract')
    expect(play).toContain('playImportUnboxSequence')
  })

  it('真实抽样：大批量 16/厚叠；动画预算 ≤ 2500；失败明细复用 failures', () => {
    expect(meta).toContain('resolveImportUnboxSampling')
    expect(meta).toContain('sampledSuccessCards: 16')
    expect(meta).toContain('shelfFillDepth: 3')
    expect(meta).toContain('totalMs: 2340')
    expect(vue).toContain('props.failures')
    expect(vue).toContain('formatImportUnboxFailureLine')
    expect(play).toContain('sampling.totalMs')
  })

  it('零 layout 动画；仅 transform/opacity；复用 --epr-* / logo 双图', () => {
    const style = vue.match(/<style scoped>([\s\S]*?)<\/style>/)?.[1] ?? ''
    expect(style).not.toMatch(LAYOUT_ANIM_PROPS)
    expect(style).not.toMatch(/#[0-9a-fA-F]{3,8}\b/)
    expect(style).toContain('var(--epr-')
    expect(vue).toContain('brandLogoLightUrl')
    expect(vue).toContain('brandLogoDarkUrl')
    expect(vue).toContain('iur-box-logo__img--light')
    expect(vue).toContain('iur-box-logo__img--dark')
    expect(vue).toContain('el.animate(')
    expect(parcelCss).toContain('--epr-stage-bg')
    expect(parcelCss).toContain('--epr-shelf-frame-hi')
    expect(parcelCss).toContain('--epr-slip-bg-back')
    expect(parcelCss).toContain('--epr-danger')
  })

  it('运动直引 var(--motion-*)；窄面舞台固定 aspect', () => {
    expect(vue).toContain('var(--motion-duration-fast)')
    expect(vue).toContain('var(--motion-easing-standard)')
    expect(vue).toContain('aspect-ratio: 480 / 256')
    expect(vue).toContain('viewBox="0 0 480 256"')
  })
})
