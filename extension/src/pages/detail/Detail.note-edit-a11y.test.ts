/**
 * Detail 附注编辑：迁弹窗后 a11y / 焦点口径（AppModal 聚焦 + Esc 关闭）。
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const timeline = readFileSync(resolve(import.meta.dirname, 'DetailNoteTimeline.vue'), 'utf8')
const modal = readFileSync(resolve(import.meta.dirname, 'DetailNoteFormModal.vue'), 'utf8')

describe('Detail 附注编辑 a11y（弹窗）', () => {
  it('时间轴无内联 compose/edit；走 DetailNoteFormModal', () => {
    expect(timeline).toContain('DetailNoteFormModal')
    expect(timeline).toContain('openAddForm')
    expect(timeline).toContain('openEditForm')
    expect(timeline).not.toContain('detail-note-compose')
    expect(timeline).not.toContain('id="detail-note-compose"')
    expect(timeline).not.toContain('detail-note-edit')
  })

  it('弹窗：打开聚焦 textarea；Esc 经 AppModal；Cmd/Ctrl+Enter 保存', () => {
    expect(modal).toContain('focusBody')
    expect(modal).toContain('detail-note-form-body')
    expect(modal).toContain('close-on-escape')
    expect(modal).toContain('onComposerKeydown')
    expect(modal).toContain('metaKey')
    expect(modal).toContain('ctrlKey')
    expect(modal).toContain('Enter')
  })
})
