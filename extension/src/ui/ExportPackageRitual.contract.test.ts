/**
 * 导出包裹仪式契约：固定槽、仅 transform/opacity、RM、跳过入口。
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

import { describe, expect, it } from 'vitest'

const vue = readFileSync(resolve(import.meta.dirname, 'ExportPackageRitual.vue'), 'utf8')
const schedule = readFileSync(
  resolve(import.meta.dirname, 'export-package-ritual-schedule.ts'),
  'utf8'
)
const settings = readFileSync(
  resolve(import.meta.dirname, '../pages/settings/use-settings-page-data.ts'),
  'utf8'
)
const vault = readFileSync(resolve(import.meta.dirname, '../pages/vault/Vault.vue'), 'utf8')

const LAYOUT_ANIM_PROPS =
  /\b(?:transition|animation)\s*:[^;]*(?:\bwidth\b|\bheight\b|\btop\b|\bleft\b|\bright\b|\bbottom\b|\binset\b|\bmargin\b|\bpadding\b)/i

describe('ExportPackageRitual 契约', () => {
  it('固定舞台 240×200；SVG viewBox 同尺；零跳变槽', () => {
    expect(vue).toContain('width: 240px')
    expect(vue).toContain('height: 200px')
    expect(vue).toContain('viewBox="0 0 240 200"')
    expect(vue).toContain('data-testid="export-package-ritual-stage"')
    expect(vue).toContain('min-width: 240px')
    expect(vue).toContain('max-width: 240px')
  })

  it('零 layout 动画：样式块无 width/height/inset/margin/padding 进 transition/animation', () => {
    const style = vue.match(/<style scoped>([\s\S]*?)<\/style>/)?.[1] ?? ''
    expect(style).not.toMatch(LAYOUT_ANIM_PROPS)
    expect(vue).toMatch(/will-change:\s*transform,\s*opacity/)
    expect(vue).toContain('el.animate(')
    expect(vue).toContain('transform:')
    expect(vue).toContain('opacity:')
  })

  it('RM：prefersReducedMotion → 直落；样式有 reduced-motion transition:none', () => {
    expect(vue).toContain('prefersReducedMotion()')
    expect(vue).toContain('reducedMotion:')
    expect(vue).toMatch(/prefers-reduced-motion:\s*reduce[\s\S]*transition:\s*none/)
    expect(schedule).toContain('reducedMotion')
  })

  it('可跳过：skip 钮 + handleSkip → dismiss', () => {
    expect(vue).toContain('data-testid="export-package-ritual-skip"')
    expect(vue).toContain('handleSkip')
    expect(vue).toContain("emit('dismiss')")
    expect(vue).toContain("t('export_package_ritual_skip')")
  })

  it('条数驱动时序 + 标签字段（条数/大小/日期/校验）', () => {
    expect(vue).toContain('buildExportPackageRitualSchedule')
    expect(vue).toContain('label.itemCount')
    expect(vue).toContain('label?.sizeLabel')
    expect(vue).toContain('label?.dateLabel')
    expect(vue).toContain('label?.checksumShort')
    expect(schedule).toContain('EXPORT_PACKAGE_RITUAL_TOTAL_CAP_MS')
    expect(schedule).toContain('EXPORT_PACKAGE_RITUAL_INDIVIDUAL_MAX')
  })

  it('飞入幕元素存在：逐条 item + 汇流 stream；条数联动 resolveFlySlots', () => {
    expect(vue).toContain('data-testid="export-package-ritual-fly"')
    expect(vue).toContain('data-testid="export-package-ritual-item"')
    expect(vue).toContain('data-testid="export-package-ritual-stream"')
    expect(vue).toContain('data-ritual-part="item"')
    expect(vue).toContain('data-ritual-part="stream"')
    expect(vue).toContain('data-ritual-part="mouth"')
    expect(vue).toContain('resolveExportPackageRitualFlySlots')
    expect(vue).toContain('flySlots.flyElementCount')
    expect(vue).toContain(':data-fly-count="flySlots.flyElementCount"')
    expect(vue).toContain(':data-item-count="flySlots.itemCount"')
    expect(vue).toMatch(/飞入幕[\s\S]*el\.animate\(/)
    expect(schedule).toContain('resolveExportPackageRitualFlySlots')
    expect(schedule).toContain('flyElementCount')
  })

  it('成功旁演接线：Settings/Vault 下载成功 play；失败 toast 不 play', () => {
    expect(settings).toContain('playExportPackageRitual')
    expect(settings).toContain('downloadLocalMemoryBackup')
    expect(settings).toContain("showToastError(t('settings_error_local_export'))")
    expect(settings).not.toMatch(
      /showToastError\(t\('settings_error_local_export'\)\)[\s\S]{0,120}playExportPackageRitual/
    )
    expect(vault).toContain('playExportPackageRitual')
    expect(vault).toContain('ExportPackageRitualHost')
    expect(vault).toContain("showToastError(t('error_detail_export_operation_failed'))")
  })
})
