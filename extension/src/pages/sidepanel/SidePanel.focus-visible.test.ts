/**
 * SidePanel：弱焦点补系统环（F2）样式契约。
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

describe('SidePanel focus-visible 样式契约（F2）', () => {
  it('.recall-banner-more:focus-visible 用系统焦点环，无 outline: none', () => {
    const source = readFileSync(resolve(import.meta.dirname, 'sidepanel-shell.css'), 'utf8')
    const focusBlock = source.match(/\.recall-banner-more:focus-visible\s*\{[^}]+\}/)?.[0]
    expect(focusBlock).toBeTruthy()
    expect(focusBlock).toContain('outline: 2px solid var(--focus-ring)')
    expect(focusBlock).toContain('outline-offset: 2px')
    expect(focusBlock).not.toContain('outline: none')
  })
})
