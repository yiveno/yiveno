/**
 * 导入划重点弹窗：内容区 min-height 恒定；无进度条 / 百分比；完成态接拆箱上架仪式。
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

import { describe, expect, it } from 'vitest'

const modalVuePath = resolve(import.meta.dirname, 'ImportHighlightsModal.vue')

describe('导入划重点弹窗几何契约', () => {
  it('stage 四态同高：height/min/max 同源 CSS 变量；预览判断区不挤占仪式主体', () => {
    const vue = readFileSync(modalVuePath, 'utf8')
    expect(vue).toContain('IMPORT_HIGHLIGHTS_STAGE_HEIGHT')
    expect(vue).toContain('--import-highlights-stage-height')
    const style = vue.match(/<style scoped>([\s\S]*?)<\/style>/)?.[1] ?? ''
    expect(style).toMatch(
      /\.import-highlights-stage\s*\{[\s\S]*?min-height:\s*var\(--import-highlights-stage-height\)/
    )
    expect(style).toMatch(/:deep\(\.import-unbox-ritual\)\s*\{[\s\S]*?flex:\s*none/)
    expect(vue).toContain('import-preview-panel')
    expect(vue).toContain('import-preview-stats')
    expect(vue).toContain('import-preview-samples')
    expect(vue).toContain('import-preview-source-file')
    expect(vue).toContain('import-preview-confirm')
    expect(vue).toContain('import-preview-discard')
    expect(vue).toContain('import-preview-disabled-reason')
    expect(vue).toMatch(/size="md"/)
    expect(vue).toMatch(/body-overflow="hidden"/)
  })

  it('导入中与拆箱动画共用同弹窗：真实进度条叠于舞台下方并保留取消；完成/取消态切换完整', () => {
    const vue = readFileSync(modalVuePath, 'utf8')
    expect(vue).not.toContain("phase === 'parsing' || phase === 'importing'")
    expect(vue).toContain("phase === 'parsing'")
    expect(vue).toContain('#importing-overlay')
    expect(vue).toContain('#importing-footer')
    expect(vue).toContain('data-testid="import-importing-progress"')
    expect(vue).toContain('data-testid="import-importing-status"')
    expect(vue).toContain('data-testid="import-importing-cancel"')
    expect(vue).toContain(':cancelled="Boolean(importReport?.cancelled)"')
    expect(vue).toMatch(/AppLinearProgress/)
    expect(vue).toMatch(/import_importing_progress/)
    expect(vue).toMatch(/importProgress\.done \/ importProgress\.total/)
    expect(vue).toMatch(/cancelImport/)
    expect(vue).toMatch(/ImportUnboxRitual/)
    expect(vue).toMatch(/:act="ritualAct"/)
    expect(vue).toMatch(/import_unbox_shelved_count/)
    expect(vue).toMatch(/import_unbox_result_failed_both/)
    expect(vue).toContain('data-testid="import-preview-full-backup-notice"')
    expect(vue).not.toContain('import_backup_open_settings_restore')
    expect(vue).not.toContain('import-unbox-ritual-undo')
    expect(vue).not.toContain('import_unbox_undone_count')
    expect(vue).not.toContain('import_unbox_undo')
    expect(vue).not.toContain('import_undo_result')
    expect(vue).not.toContain('undoLastImport')
  })
})
