/**
 * 全站骨架批：页头两行 / 对齐轴 / Settings sticky / Detail 居中与返回（§6.3）。
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const pagesDir = import.meta.dirname

describe('全站骨架 · 页头两行（§6.3.0）', () => {
  it('Vault 主副标题折行，无同行圆点分隔', () => {
    const source = readFileSync(resolve(pagesDir, 'vault/Vault.vue'), 'utf8')
    expect(source).not.toContain('vault-title-sep')
    expect(source).not.toMatch(/vault-title[\s\S]*?·[\s\S]*?vault-subtitle/)
    expect(source).toMatch(/<h1 class="vault-title ui-page-title">/)
    expect(source).toMatch(/<p class="vault-subtitle">/)
  })

  it.each([
    ['settings/Settings.vue', 'settings-title', 'settings-subtitle'],
    ['review/ReviewPage.vue', 'review-title', 'review-subtitle']
  ] as const)('%s 主副为独立块（非同行拼圆点）', (rel, titleClass, subtitleClass) => {
    const source = readFileSync(resolve(pagesDir, rel), 'utf8')
    expect(source).toContain(`class="${titleClass} ui-page-title"`)
    expect(source).toContain(subtitleClass)
    expect(source).not.toMatch(
      new RegExp(`${titleClass}[\\s\\S]{0,120}·[\\s\\S]{0,80}${subtitleClass}`)
    )
  })

  it('Detail：页头大标题 + 二级 meta 行（摘录改版；无 detail-subtitle）', () => {
    const source = readFileSync(resolve(pagesDir, 'detail/Detail.vue'), 'utf8')
    expect(source).toContain('class="detail-title ui-page-title"')
    expect(source).toContain('detail-header-meta')
    expect(source).not.toContain('detail-subtitle')
    expect(source).not.toMatch(/detail-title[\s\S]{0,120}·[\s\S]{0,80}detail-header-meta/)
  })
})

describe('全站骨架 · Settings 左栏 sticky（§6.3.1）', () => {
  it('settings-section-tabs 使用 position sticky + max-height 矮屏滚动兜底', () => {
    const source = readFileSync(resolve(pagesDir, 'settings/Settings.vue'), 'utf8')
    expect(source).toMatch(/\.settings-section-tabs\s*\{[\s\S]*?position:\s*sticky/)
    expect(source).toMatch(/\.settings-section-tabs\s*\{[\s\S]*?top:\s*0/)
    expect(source).toMatch(/\.settings-section-tabs\s*\{[\s\S]*?max-height:\s*min\(/)
    expect(source).toMatch(/\.settings-section-tabs\s*\{[\s\S]*?overflow:\s*hidden\s+auto/)
  })
})

describe('全站骨架 · Detail 同宽顶栏与返回金库（§6.3.2）', () => {
  it('detail-shell 与双栏壳同宽 960；阅读栏 720 居中', () => {
    const source = readFileSync(resolve(pagesDir, 'detail/Detail.vue'), 'utf8')
    expect(source).toMatch(/\.detail-shell\s*\{[\s\S]*?width:\s*100%/)
    expect(source).toMatch(/\.detail-shell\s*\{[\s\S]*?max-width:\s*960px/)
    expect(source).toMatch(/\.detail-shell\s*\{[\s\S]*?margin:\s*0\s+auto/)
    expect(source).toMatch(/\.detail-reading\s*\{[\s\S]*?max-width:\s*720px/)
    expect(source).toMatch(/\.detail-reading\s*\{[\s\S]*?margin:\s*0\s+auto/)
  })

  it('页头有轻量返回金库（左箭头）并绑 handleOpenVault', () => {
    const source = readFileSync(resolve(pagesDir, 'detail/Detail.vue'), 'utf8')
    expect(source).toMatch(/data-testid="detail-back-to-vault"[\s\S]*?@click="handleOpenVault"/)
    expect(source).toContain("t('detail_back_to_vault')")
    expect(source).toMatch(/name="arrow_left"/)
  })
})
