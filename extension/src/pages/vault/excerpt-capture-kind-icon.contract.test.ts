/**
 * 录入方式纯 icon 契约：列表卡 / 详情页无录入方式可见文案；域名文案可保留。
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

import { describe, expect, it } from 'vitest'

const vaultList = readFileSync(resolve(import.meta.dirname, 'ExcerptVaultList.vue'), 'utf8')
const typeCardQuote = readFileSync(
  resolve(import.meta.dirname, '../../ui/TypeCardHighlightQuote.vue'),
  'utf8'
)
const detailVue = readFileSync(resolve(import.meta.dirname, '../detail/Detail.vue'), 'utf8')
const metaTs = readFileSync(
  resolve(import.meta.dirname, '../detail/detail-excerpt-header-meta.ts'),
  'utf8'
)

describe('录入方式纯 icon 契约', () => {
  it('映射闭集：selection/manual/screenshot/auto_extract → highlighter/keyboard/image/sparkles', () => {
    expect(metaTs).toContain("case 'selection':\n      return 'highlighter'")
    expect(metaTs).toContain("case 'manual':\n      return 'keyboard'")
    expect(metaTs).toContain("case 'screenshot':\n      return 'image'")
    expect(metaTs).toContain("case 'auto_extract':\n      return 'sparkles'")
  })

  it('Vault 列表：禁 manual_excerpt_source_manual 可见文案；icon label 走 detail_capture_kind_*', () => {
    expect(vaultList).not.toContain('manual_excerpt_source_manual')
    expect(vaultList).toContain('sourceOriginIconLabel')
    expect(vaultList).toContain('resolveDetailCaptureKindLabelKey')
    expect(vaultList).toContain('origin-icon-label')
    expect(vaultList).toContain('sourceFooterLabel(row) || undefined')
  })

  it('TypeCardHighlightQuote：origin glyph 同源 title/aria；无录入方式可见插值', () => {
    expect(typeCardQuote).toContain('originIconLabel')
    expect(typeCardQuote).toContain('resolvedOriginIconLabel')
    expect(typeCardQuote).toMatch(/:title="resolvedOriginIconLabel \|\| undefined"/)
    expect(typeCardQuote).toMatch(/:aria-label="resolvedOriginIconLabel \|\| undefined"/)
    expect(typeCardQuote).not.toMatch(/\{\{\s*originIconLabel\s*\}\}/)
  })

  it('Detail 二级行：capture kind 纯 icon；无可见 t(excerptCaptureKindLabelKey) 文本节点', () => {
    expect(detailVue).toContain('detail-header-meta__capture-kind')
    expect(detailVue).toContain(':title="t(excerptCaptureKindLabelKey)"')
    expect(detailVue).toContain(':aria-label="t(excerptCaptureKindLabelKey)"')
    expect(detailVue).not.toMatch(
      /class="detail-header-meta__item">\{\{\s*t\(excerptCaptureKindLabelKey\)\s*\}\}/
    )
  })
})
