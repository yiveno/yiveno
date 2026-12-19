import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

import {
  assertProductSurfaceLabelAllowed,
  classifyProductSurfaceHit,
  findProductSurfaceLabelViolation,
  findProductSurfaceL1Hit,
  findStaleProductSurfaceExemptKeys,
  PRODUCT_SURFACE_EXEMPT_KEYS,
  scanEnMessagesForProductSurfaceViolations,
  scanMessagesForProductSurfaceViolations
} from '@/infrastructure/i18n/product-surface-label-policy'

const enMessagesPath = join(
  dirname(fileURLToPath(import.meta.url)),
  '../../../public/_locales/en/messages.json'
)

function loadEnMessages(): Record<string, { message?: string }> {
  return JSON.parse(readFileSync(enMessagesPath, 'utf8')) as Record<string, { message?: string }>
}

describe('product-surface-label-policy', () => {
  it('findProductSurfaceLabelViolation 命中 search 动词形态，research 不命中', () => {
    expect(findProductSurfaceLabelViolation('Search memories')).toBe('Search')
    expect(findProductSurfaceLabelViolation('she searches the vault')).toBe('searches')
    expect(findProductSurfaceLabelViolation('I only searched the first part')).toBe('searched')
    expect(findProductSurfaceLabelViolation('still searching')).toBe('searching')
    expect(findProductSurfaceLabelViolation('research notes')).toBeNull()
    expect(findProductSurfaceLabelViolation('Find again')).toBeNull()
  })

  it('assertProductSurfaceLabelAllowed 拒绝 Search / Library', () => {
    expect(() => assertProductSurfaceLabelAllowed('Search memories')).toThrow(/Search/)
    expect(() => assertProductSurfaceLabelAllowed('Open your Library')).toThrow(/Library/i)
    expect(() => assertProductSurfaceLabelAllowed('Find again')).not.toThrow()
    expect(() => assertProductSurfaceLabelAllowed('Open your vault')).not.toThrow()
  })

  it('findProductSurfaceLabelViolation 命中 Library，vault 不命中', () => {
    expect(findProductSurfaceLabelViolation('Your library is large')).toBe('library')
    expect(findProductSurfaceLabelViolation('Your vault is large')).toBeNull()
  })

  it('L1 en 新词表命中与不命中', () => {
    expect(findProductSurfaceL1Hit('Dreaming organized notes', 'en')).toMatch(/dreaming/i)
    expect(findProductSurfaceL1Hit('Excerpt embeddings left', 'en')).toMatch(/embeddings/i)
    expect(findProductSurfaceL1Hit('Already up to date', 'en')).toBeNull()
    expect(findProductSurfaceL1Hit('Save-time understanding left', 'en')).toBeNull()
  })

  it('L1 zh 新词表命中与不命中', () => {
    expect(findProductSurfaceL1Hit('摘录向量剩余', 'zh_CN')).toBe('向量')
    expect(findProductSurfaceL1Hit('需要登录态才能抓取', 'zh_CN')).toBe('登录态')
    expect(findProductSurfaceL1Hit('已是最新', 'zh_CN')).toBeNull()
    expect(findProductSurfaceL1Hit('保存时理解剩余次数', 'zh_CN')).toBeNull()
    // 「匹配额度」跨词粘连不得误报「配额」
    expect(findProductSurfaceL1Hit('更高的每日云端智能匹配额度', 'zh_CN')).toBeNull()
    expect(findProductSurfaceL1Hit('AI 配额暂时用完了', 'zh_CN')).toBe('配额')
  })

  it('豁免 key 放行可豁免 L1，Search 永不豁免', () => {
    const exemptKey = Object.keys(PRODUCT_SURFACE_EXEMPT_KEYS)[0]
    expect(exemptKey).toBeTruthy()
    expect(classifyProductSurfaceHit('Clue-help quota left', 'en', { keyExempt: true })).toBeNull()
    expect(classifyProductSurfaceHit('Search your vault', 'en', { keyExempt: true })).toEqual({
      level: 'L1',
      matched: 'Search'
    })
    expect(classifyProductSurfaceHit('请用搜索找东西', 'zh_CN', { keyExempt: true })).toEqual({
      level: 'L1',
      matched: '搜索'
    })
  })

  it('scanEnMessagesForProductSurfaceViolations 对全量 en messages 无 L1（豁免后）', () => {
    const violations = scanEnMessagesForProductSurfaceViolations(loadEnMessages())
    expect(violations).toEqual([])
  })

  it('scanMessagesForProductSurfaceViolations 检出未豁免 L1', () => {
    const { errors } = scanMessagesForProductSurfaceViolations(
      {
        ok_key: { message: 'Find it' },
        bad_key: { message: 'Search your vault' },
        quota_key: { message: 'Your quota is empty' }
      },
      'en'
    )
    expect(errors.map(v => v.key).sort()).toEqual(['bad_key', 'quota_key'])
  })

  it('豁免清单无腐烂 key（相对 en messages）', () => {
    expect(findStaleProductSurfaceExemptKeys(Object.keys(loadEnMessages()))).toEqual([])
  })
})
