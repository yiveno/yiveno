/**
 * 详情页正文卡操作行「回到原文位置」icon 入口契约与未找到诚实文案校验（2-101-9）。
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

describe('Detail 正文卡回到原文位置契约', () => {
  it('正文卡操作行在复制与关闭 icon 同行提供纯 icon 定位入口，点击走 OPEN_SOURCE_AND_LOCATE_EXCERPT', () => {
    expect(vue).toMatch(
      /detail-excerpt-copy-row[\s\S]*?detail-copy[\s\S]*?v-if="showOpenSource"[\s\S]*?detail-locate-source[\s\S]*?detail_locate_source[\s\S]*?@click="locateExcerptInSource"[\s\S]*?name="locate_fixed"[\s\S]*?size="18px"[\s\S]*?detail-close/
    )
    expect(vue).toContain("callBackground('OPEN_SOURCE_AND_LOCATE_EXCERPT'")
    expect(vue).toContain('selectedText: current.payload.selectedText')
    expect(vue).toContain('contextBefore: current.payload.contextBefore')
    expect(vue).toContain('contextAfter: current.payload.contextAfter')
  })

  it('已移除来源旁靶心重复入口与底部「原文」文案按钮', () => {
    expect(vue).not.toContain('detail-header-meta__source')
    expect(vue).not.toContain('detail_open_source')
  })

  it('未找到文案精确匹配用户定版并具备英文对应项', () => {
    expect(zhMessages.locate_excerpt_not_found?.message).toBe('原页面已变化，没找到当时划的内容')
    expect(enMessages.locate_excerpt_not_found?.message).toBeTruthy()
    expect(zhMessages.detail_locate_source?.message).toBe('回到原文位置')
    expect(enMessages.detail_locate_source?.message).toBeTruthy()
  })
})
