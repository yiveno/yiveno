/**
 * Detail 附注编辑焦点与 aria（UIUX-25）。
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const source = readFileSync(resolve(import.meta.dirname, 'Detail.vue'), 'utf8')

describe('Detail 附注编辑 a11y（UIUX-25）', () => {
  it('进入编辑聚焦 textarea；带 aria-label；Escape 取消；退出还原触发按钮', () => {
    expect(source).toContain('NOTE_TEXTAREA_ID')
    expect(source).toContain('noteEditTriggerEl')
    expect(source).toContain('onNoteEditKeydown')
    expect(source).toContain("event.key !== 'Escape'")
    expect(source).toContain(':aria-label="t(\'detail_note_label\')"')
    expect(source).toContain('document.getElementById(NOTE_TEXTAREA_ID)?.focus()')
    expect(source).toContain('trigger?.focus()')
  })
})
