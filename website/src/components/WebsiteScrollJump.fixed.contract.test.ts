/**
 * 官网 WebsiteScrollJump：一律 fixed；无 absolute 分支。
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const vuePath = resolve(import.meta.dirname, 'WebsiteScrollJump.vue')

describe('WebsiteScrollJump fixed 定位契约', () => {
  it('hostStyle 硬编码 position:fixed；无 position prop', () => {
    const vue = readFileSync(vuePath, 'utf8')
    expect(vue).toMatch(/position:\s*'fixed'/)
    expect(vue).not.toMatch(/position\?:\s*'fixed'\s*\|\s*'absolute'/)
    expect(vue).not.toMatch(/position:\s*props\.position/)
    expect(vue).toMatch(/insetRight:\s*'var\(--space-md\)'/)
  })
})
