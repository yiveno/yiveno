/**
 * 官网全覆盖：MainLayout 挂 WebsiteScrollJump（document fixed）。
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const layoutPath = resolve(import.meta.dirname, 'MainLayout.astro')

describe('MainLayout scroll jump 覆盖契约', () => {
  it('挂载 WebsiteScrollJump client:idle；无 absolute', () => {
    const source = readFileSync(layoutPath, 'utf8')
    expect(source).toMatch(
      /import WebsiteScrollJump from ['\"]\.\.\/components\/WebsiteScrollJump\.vue['\"]/
    )
    expect(source).toMatch(/<WebsiteScrollJump\s+client:idle\s*\/>/)
    expect(source).not.toMatch(/WebsiteScrollJump[^>]*\bposition=/)
  })
})
