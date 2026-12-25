/**
 * F-05：Composer 键入长高经 rAF 合并，禁每键同步 scrollHeight 回流。
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

import { describe, expect, it } from 'vitest'

const vue = readFileSync(resolve(import.meta.dirname, 'RecallComposer.vue'), 'utf8')

describe('RecallComposer · F-05 键入回流', () => {
  it('resizeInput 经 rAF 合并；真实 layout 读写在 resizeInputNow', () => {
    expect(vue).toMatch(/function resizeInputNow\(/)
    expect(vue).toMatch(/requestAnimationFrame/)
    expect(vue).toMatch(/resizeInputRafId/)
    expect(vue).toMatch(/function resizeInput\(\): void \{[\s\S]*?requestAnimationFrame/)
    expect(vue).toMatch(/cancelAnimationFrame\(resizeInputRafId\)/)
  })
})
