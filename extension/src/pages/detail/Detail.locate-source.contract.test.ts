/**
 * 详情页来源旁「回到原文位置」icon 入口契约与未找到诚实文案校验（2-101-9）。
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const vue = readFileSync(resolve(import.meta.dirname, 'Detail.vue'), 'utf8')
const zhMessages = JSON.parse(
  readFileSync(resolve(import.meta.dirname, '../../../public/_locales/zh_CN/messages.json'), 'utf8')
) as Record<string, { message: string }>
const enMessages = JSON.parse(
  readFileSync(resolve(import.meta.dirname, '../../../public/_locales/en/messages.json'), 'utf8')
) as Record<string, { message: string }>

describe('Detail 来源旁回到原文位置契约', () => {
  it('来源链接旁紧邻 locate_fixed icon 按钮，触发 locateExcerptInSource', () => {
    expect(vue).toMatch(
      /detail-header-meta__source[\s\S]*?detail-header-meta__link[\s\S]*?detail-locate-source[\s\S]*?detail_locate_source[\s\S]*?@click="locateExcerptInSource"[\s\S]*?name="locate_fixed"/
    )
    expect(vue).toContain("callBackground('OPEN_SOURCE_AND_LOCATE_EXCERPT'")
    expect(vue).toContain('selectedText: current.payload.selectedText')
    expect(vue).toContain('contextBefore: current.payload.contextBefore')
    expect(vue).toContain('contextAfter: current.payload.contextAfter')
  })

  it('未找到文案精确匹配用户定版并具备英文对应项', () => {
    expect(zhMessages.locate_excerpt_not_found?.message).toBe('原页面已变化，没找到当时划的内容')
    expect(enMessages.locate_excerpt_not_found?.message).toBeTruthy()
    expect(zhMessages.detail_locate_source?.message).toBe('回到原文位置')
    expect(enMessages.detail_locate_source?.message).toBeTruthy()
  })
})
