/**
 * Detail 附注：新增走弹窗；编辑点正文内联（失焦保存 / Esc 取消）。
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const timeline = readFileSync(resolve(import.meta.dirname, 'DetailNoteTimeline.vue'), 'utf8')
const modal = readFileSync(resolve(import.meta.dirname, 'DetailNoteFormModal.vue'), 'utf8')

describe('Detail 附注编辑 a11y', () => {
  it('新增走 DetailNoteFormModal；编辑走 beginInlineEdit', () => {
    expect(timeline).toContain('DetailNoteFormModal')
    expect(timeline).toContain('openAddForm')
    expect(timeline).toContain('beginInlineEdit')
    expect(timeline).toContain('detail-note-edit-')
    expect(timeline).not.toContain('openEditForm')
    expect(timeline).not.toContain('id="detail-note-compose"')
  })

  it('新增弹窗：打开聚焦 textarea；Esc 经 AppModal；Cmd/Ctrl+Enter 保存', () => {
    expect(modal).toContain('focusBody')
    expect(modal).toContain('detail-note-form-body')
    expect(modal).toContain('close-on-escape')
    expect(modal).toContain('onComposerKeydown')
    expect(modal).toContain('metaKey')
    expect(modal).toContain('ctrlKey')
    expect(modal).toContain('Enter')
  })
})
