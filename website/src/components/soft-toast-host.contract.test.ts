/**
 * SoftToastHost：粘性错误露出关闭钮；等待 info 不露关闭（口径不变）。
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const source = readFileSync(resolve(import.meta.dirname, 'SoftToastHost.vue'), 'utf8')

describe('SoftToastHost 错误粘性关闭', () => {
  it('仅 sticky error 显示 dismiss；等待 info 不显示', () => {
    expect(source).toContain('showDismiss')
    expect(source).toContain("item.sticky && item.tone === 'error'")
    expect(source).toContain('soft-toast__dismiss')
    expect(source).toContain("t('toast.dismiss')")
    expect(source).toContain('pointer-events: auto')
  })
})
