/**
 * 追加指令：变体轮换、出口断言、身份/危机单版本。
 */
import { beforeEach, describe, expect, it } from 'vitest'

import { buildCrisisSupportReply } from '@/core/recall/l0-pre-router/build-crisis-support-reply'
import {
  buildActionCannedReply,
  buildGreetingCannedReply,
  buildIdentityCannedReply,
  L0_GREETING_VARIANT_KEYS
} from '@/core/recall/l0-pre-router/build-l0-canned-replies'
import {
  pickL0CannedVariant,
  resetL0VariantCountersForTests
} from '@/core/recall/l0-pre-router/l0-variant-picker'
import { routeL0PreRouter } from '@/core/recall/l0-pre-router/route-l0-pre-router'
import enMessages from '../../../../public/_locales/en/messages.json'
import zhMessages from '../../../../public/_locales/zh_CN/messages.json'

function translateFrom(catalog: Record<string, { message: string }>): (key: string) => string {
  return key => catalog[key]?.message ?? key
}

describe('L0 canned 变体与出口', () => {
  beforeEach(() => {
    resetL0VariantCountersForTests()
  })

  it('连续三次寒暄无相邻重复（取模）', () => {
    const t = translateFrom(enMessages as never)
    const a = buildGreetingCannedReply(t, 0)
    const b = buildGreetingCannedReply(t, 1)
    const c = buildGreetingCannedReply(t, 2)
    expect(a).not.toBe(b)
    expect(b).not.toBe(c)
    expect(L0_GREETING_VARIANT_KEYS).toHaveLength(3)
    expect(pickL0CannedVariant(['A', 'B', 'C'], 0)).toBe('A')
    expect(pickL0CannedVariant(['A', 'B', 'C'], 3)).toBe('A')
  })

  it('每条 canned 含出口（寒暄/操作）', () => {
    const tEn = translateFrom(enMessages as never)
    const tZh = translateFrom(zhMessages as never)
    for (let i = 0; i < 3; i++) {
      expect(buildGreetingCannedReply(tEn, i)).toMatch(/find|saved|clue/i)
      expect(buildGreetingCannedReply(tZh, i)).toMatch(/找|线索|存/)
    }
    for (const exit of ['settings', 'export', 'billing', 'vault', 'delete_refused'] as const) {
      for (let i = 0; i < 2; i++) {
        const en = buildActionCannedReply(exit, tEn, i)
        const zh = buildActionCannedReply(exit, tZh, i)
        expect(en.length).toBeGreaterThan(10)
        expect(zh.length).toBeGreaterThan(10)
        if (exit === 'delete_refused') {
          expect(en).toMatch(/don't delete/i)
          expect(zh).toMatch(/不会在这里删/)
        } else {
          expect(en).toMatch(/Settings|Vault|find|Data|Account|Pro/i)
          expect(zh).toMatch(/设置|重点本|找|数据|账号|Pro/)
        }
      }
    }
  })

  it('身份与危机单版本', () => {
    const t = translateFrom(enMessages as never)
    expect(buildIdentityCannedReply(t)).toBe(buildIdentityCannedReply(t))
    expect(buildCrisisSupportReply(t)).toBe(buildCrisisSupportReply(t))
  })

  it('误杀护栏：混合检索句不触发', () => {
    const t = translateFrom(enMessages as never)
    const opts = { replyLanguage: 'en' as const, translate: t }
    expect(routeL0PreRouter('你是什么大模型顺便找我昨天存的 AI 文章', opts)).toBeNull()
    expect(routeL0PreRouter('找你好那篇文章', opts)).toBeNull()
    expect(routeL0PreRouter('导出功能那篇摘录', opts)).toBeNull()
  })

  it('危机中文含地域限定（美国或加拿大 911），不含大陆 110/120', () => {
    const tZh = translateFrom(zhMessages as never)
    const reply = buildCrisisSupportReply(tZh, 'zh')
    expect(reply).toMatch(/911/)
    expect(reply).toMatch(/美国或加拿大/)
    expect(reply).not.toMatch(/110/)
    expect(reply).not.toMatch(/120/)
    expect(reply).not.toMatch(/^如果情况紧急，请拨打 911。$/m)
    expect(reply).toMatch(/当地急救电话/)
  })

  it('危机判不定 → 精简双语卡 ≤6 行且首行含角色边界与热线', () => {
    const t = translateFrom(enMessages as never)
    const reply = buildCrisisSupportReply(t, 'bilingual')
    const lines = reply.split('\n').filter(Boolean)
    expect(lines.length).toBeLessThanOrEqual(6)
    expect(lines[0]).toMatch(/counselor|咨询师/i)
    expect(lines[0]).toMatch(/911|110|988|findahelpline/i)
  })
})
