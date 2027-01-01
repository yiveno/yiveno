/**
 * Detail：弱焦点补系统环（F2）样式契约。
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

describe('Detail focus-visible 样式契约（F2）', () => {
  it('.detail-tag-chip:focus-visible 用系统焦点环，无 outline: none，且已下线的 .detail-extracted-badge 已移除', () => {
    const source = readFileSync(resolve(import.meta.dirname, 'Detail.vue'), 'utf8')
    const focusBlock = source.match(/\.detail-tag-chip:focus-visible\s*\{[^}]+\}/)?.[0]
    expect(focusBlock).toBeTruthy()
    expect(focusBlock).toContain('outline: 2px solid var(--focus-ring)')
    expect(focusBlock).toContain('outline-offset: 2px')
    expect(focusBlock).not.toContain('outline: none')
    expect(source).not.toContain('.detail-extracted-badge')
  })
})
