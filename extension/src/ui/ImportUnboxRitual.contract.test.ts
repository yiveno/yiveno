/**
 * 导入拆箱上架契约：两幕同容器、结果先行、无进度条、密度真实、RM 直达、撤销中途。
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
const settingsHost = readFileSync(resolve(import.meta.dirname, 'ImportUnboxRitualHost.vue'), 'utf8')
const settingsData = readFileSync(
  resolve(import.meta.dirname, '../pages/settings/use-settings-page-data.ts'),
  'utf8'
)
const parcelCss = readFileSync(
  resolve(import.meta.dirname, '../../../packages/design-tokens/css/parcel.css'),
  'utf8'
)

const LAYOUT_ANIM_PROPS =
  /\b(?:transition|animation)\s*:[^;]*(?:\bwidth\b|\bheight\b|\btop\b|\bleft\b|\bright\b|\bbottom\b|\binset\b|\bmargin\b|\bpadding\b)/i

describe('ImportUnboxRitual 契约', () => {
  it('两幕同容器：预览+完成接同一 ImportUnboxRitual；无独立预览计数/抽样区', () => {
    expect(modal).toContain('ImportUnboxRitual')
    expect(modal).toContain(':act="ritualAct"')
    expect(modal).toContain("ritualAct === 'preview'")
    expect(modal).not.toContain('import-highlights-stats')
    expect(modal).not.toContain('import-highlights-samples')
    expect(modal).not.toContain('import_preview_sample_heading')
    expect(vue).toContain("act === 'preview'")
    expect(vue).toContain('import-unbox-waybill')
    expect(vue).toContain('import-unbox-ritual-confirm')
    expect(vue).not.toContain('<dialog')
  })

  it('结果先行：计数 / 失败 / 撤销 t=0 可点不置灰；Settings 可关撤销', () => {
    expect(vue).toContain('import-unbox-ritual-count')
    expect(vue).toContain('import-unbox-ritual-undo')
    expect(vue).toContain('enterUndoneVisual()')
    expect(vue).toContain("emit('undo')")
    expect(vue).toContain('showUndo')
    expect(vue).not.toMatch(/import-unbox-ritual-undo[^>]*(?:disabled|:disabled)/)
    expect(vue).toContain('v-if="hasFailures"')
    expect(settingsHost).toContain(':show-undo="state.showUndo"')
    expect(settingsData).toContain('prepareImportUnboxRitual')
    expect(settingsData).toContain('showUndo: false')
    expect(settingsData).not.toMatch(/showToastSuccess\(\s*t\('settings_privacy_restore_done'/)
  })

  it('完成态去重：标题只留已上架至重点本；无右上已上架胶囊；文案不写全部完成', () => {
    expect(vue).toContain('titleSettled')
    expect(vue).not.toContain('statusShelved')
    expect(vue).toContain('statusUndone')
    expect(vue).not.toMatch(/role=["']progressbar["']/)
    expect(vue).not.toContain('全部完成')
    expect(vue).not.toContain('all complete')
    expect(vue).not.toContain('All done')
    expect(vue).toContain('shelvedCount')
  })

  it('密度真实：1 条 1 格；occupiedCubbies；RM 直达；撤销中途', () => {
    expect(meta).toContain('occupiedCubbies')
    expect(meta).toContain('visibleShelfCards')
    expect(meta).toContain('sampledSuccessCards: 16')
    expect(meta).toContain('shelfFillDepth: 3')
    expect(play).toContain('sampling.occupiedCubbies')
    expect(vue).toContain('prefersReducedMotion()')
    expect(vue).toMatch(/prefersReducedMotion\(\)[\s\S]{0,80}applySettled/)
    expect(vue).toContain('enterUndoneVisual')
    expect(play).toContain('playImportUnboxUndoRetract')
    expect(play).toContain('applyImportUnboxPreviewSealed')
  })

  it('零 layout 动画；仅 transform/opacity；复用 --epr-* / logo 双图', () => {
    const style = vue.match(/<style scoped>([\s\S]*?)<\/style>/)?.[1] ?? ''
    expect(style).not.toMatch(LAYOUT_ANIM_PROPS)
    expect(style).not.toMatch(/#[0-9a-fA-F]{3,8}\b/)
    expect(style).toContain('var(--epr-')
    expect(vue).toContain('brandLogoLightUrl')
    expect(vue).toContain('brandLogoDarkUrl')
    expect(vue).toContain('el.animate(')
    expect(parcelCss).toContain('--epr-stage-bg')
    expect(parcelCss).toContain('--epr-danger')
  })

  it('运动直引 var(--motion-*)；窄面舞台固定 aspect', () => {
    expect(vue).toContain('var(--motion-duration-fast)')
    expect(vue).toContain('var(--motion-easing-standard)')
    expect(vue).toContain('aspect-ratio: 480 / 256')
    expect(vue).toContain('viewBox="0 0 480 256"')
  })
})
