import { readFileSync } from 'node:fs'
import { join } from 'node:path'

import { describe, expect, it } from 'vitest'

import { testTranslateEn } from '@/core/i18n/test-translate-en'
import {
  GREETING_POOL,
  GREETING_SCENES,
  getCalendarGreeting,
  nthWeekdayOfMonth,
  parseLocaleRegion,
  pickGreetingVariant,
  resolveGreetingLocale,
  resolveGreetingScene,
  type GreetingScene
} from '@/core/recall/calendar-greeting'

function localDate(year: number, month: number, day: number, hour = 12, minute = 0): Date {
  return new Date(year, month - 1, day, hour, minute)
}

describe('parseLocaleRegion / resolveGreetingLocale', () => {
  it('从后缀解析地区；解析不出为 null', () => {
    expect(parseLocaleRegion('en-CA')).toBe('CA')
    expect(parseLocaleRegion('en-US')).toBe('US')
    expect(parseLocaleRegion('zh-CN')).toBe('CN')
    expect(parseLocaleRegion('en')).toBeNull()
    expect(parseLocaleRegion('zh')).toBeNull()
  })

  it('界面语言为准、地区从浏览器语言补', () => {
    expect(resolveGreetingLocale('zh-CN', 'en-US')).toBe('zh-US')
    expect(resolveGreetingLocale('en', 'en-CA')).toBe('en-CA')
    expect(resolveGreetingLocale('en', 'en')).toBe('en')
  })
})

describe('resolveGreetingScene · 固定节日', () => {
  const cases: Array<{ scene: GreetingScene; date: Date; locale?: string }> = [
    { scene: 'new_year', date: localDate(2026, 1, 1) },
    { scene: 'valentines', date: localDate(2026, 2, 14) },
    { scene: 'canada_day', date: localDate(2026, 7, 1), locale: 'en-CA' },
    { scene: 'independence_day', date: localDate(2026, 7, 4), locale: 'en-US' },
    { scene: 'halloween', date: localDate(2026, 10, 31) },
    { scene: 'christmas', date: localDate(2026, 12, 25) },
    { scene: 'christmas_eve', date: localDate(2026, 12, 24) },
    { scene: 'new_year_eve', date: localDate(2026, 12, 31) }
  ]

  it.each(cases)('$scene 当天命中', ({ scene, date, locale = 'en' }) => {
    expect(resolveGreetingScene(date, locale)).toBe(scene)
  })
})

describe('resolveGreetingScene · 浮动节日', () => {
  it('母亲节：2026 与 2027 均为 5 月第 2 个周日', () => {
    expect(nthWeekdayOfMonth(2026, 5, 0, 2).getTime()).toBe(localDate(2026, 5, 10, 0, 0).getTime())
    expect(nthWeekdayOfMonth(2027, 5, 0, 2).getTime()).toBe(localDate(2027, 5, 9, 0, 0).getTime())
    expect(resolveGreetingScene(localDate(2026, 5, 10), 'en')).toBe('mothers_day')
    expect(resolveGreetingScene(localDate(2027, 5, 9), 'en')).toBe('mothers_day')
  })

  it('父亲节：2026 与 2027 均为 6 月第 3 个周日', () => {
    expect(resolveGreetingScene(localDate(2026, 6, 21), 'en')).toBe('fathers_day')
    expect(resolveGreetingScene(localDate(2027, 6, 20), 'en')).toBe('fathers_day')
  })

  it('加拿大感恩节：10 月第 2 个周一（仅 CA）', () => {
    expect(resolveGreetingScene(localDate(2026, 10, 12), 'en-CA')).toBe('thanksgiving_ca')
    expect(resolveGreetingScene(localDate(2027, 10, 11), 'en-CA')).toBe('thanksgiving_ca')
    expect(resolveGreetingScene(localDate(2026, 10, 12), 'en')).not.toBe('thanksgiving_ca')
  })

  it('美国感恩节：11 月第 4 个周四（仅 US）', () => {
    expect(resolveGreetingScene(localDate(2026, 11, 26), 'en-US')).toBe('thanksgiving_us')
    expect(resolveGreetingScene(localDate(2027, 11, 25), 'en-US')).toBe('thanksgiving_us')
    expect(resolveGreetingScene(localDate(2026, 11, 26), 'en')).not.toBe('thanksgiving_us')
  })
})

describe('resolveGreetingScene · 农历', () => {
  it('表内命中且仅 zh 触发', () => {
    expect(resolveGreetingScene(localDate(2026, 2, 16), 'zh-CN')).toBe('lunar_new_year_eve')
    expect(resolveGreetingScene(localDate(2026, 2, 17), 'zh-CN')).toBe('lunar_new_year')
    expect(resolveGreetingScene(localDate(2026, 9, 25), 'zh-CN')).toBe('mid_autumn')
    expect(resolveGreetingScene(localDate(2026, 2, 16), 'en')).not.toBe('lunar_new_year_eve')
    expect(resolveGreetingScene(localDate(2026, 2, 17), 'en-US')).not.toBe('lunar_new_year')
    expect(resolveGreetingScene(localDate(2026, 9, 25), 'en')).not.toBe('mid_autumn')
  })

  it('表外年份不触发', () => {
    expect(resolveGreetingScene(localDate(2031, 2, 16), 'zh-CN')).not.toBe('lunar_new_year_eve')
  })
})

describe('resolveGreetingScene · 地区门', () => {
  it('CA/US 命中；地区不明不命中', () => {
    expect(resolveGreetingScene(localDate(2026, 7, 1), 'en-CA')).toBe('canada_day')
    expect(resolveGreetingScene(localDate(2026, 7, 1), 'en')).not.toBe('canada_day')
    expect(resolveGreetingScene(localDate(2026, 7, 1), 'zh-CN')).not.toBe('canada_day')
    expect(resolveGreetingScene(localDate(2026, 7, 4), 'en-US')).toBe('independence_day')
    expect(resolveGreetingScene(localDate(2026, 7, 4), 'en')).not.toBe('independence_day')
  })
})

describe('resolveGreetingScene · 优先级与周末节律', () => {
  it('圣诞节落周六：christmas 胜 saturday', () => {
    // 2027-12-25 周六
    expect(localDate(2027, 12, 25).getDay()).toBe(6)
    expect(resolveGreetingScene(localDate(2027, 12, 25), 'en')).toBe('christmas')
  })

  it('平安夜落周五：christmas_eve 胜 friday_afternoon', () => {
    // 2027-12-24 周五
    expect(localDate(2027, 12, 24).getDay()).toBe(5)
    expect(resolveGreetingScene(localDate(2027, 12, 24, 15), 'en')).toBe('christmas_eve')
  })

  it('周五 11:59 不命中 friday_afternoon；12:00 命中', () => {
    // 2026-01-02 周五
    expect(localDate(2026, 1, 2).getDay()).toBe(5)
    expect(resolveGreetingScene(localDate(2026, 1, 2, 11, 59), 'en')).toBe('morning')
    expect(resolveGreetingScene(localDate(2026, 1, 2, 12, 0), 'en')).toBe('friday_afternoon')
  })

  it('周一 12:00 后落回时段兜底', () => {
    // 2026-01-05 周一
    expect(localDate(2026, 1, 5).getDay()).toBe(1)
    expect(resolveGreetingScene(localDate(2026, 1, 5, 11, 59), 'en')).toBe('monday_morning')
    expect(resolveGreetingScene(localDate(2026, 1, 5, 12, 0), 'en')).toBe('afternoon')
  })

  it('普通周二落时段四段边界', () => {
    // 2026-01-06 周二
    expect(localDate(2026, 1, 6).getDay()).toBe(2)
    expect(resolveGreetingScene(localDate(2026, 1, 6, 5, 0), 'en')).toBe('morning')
    expect(resolveGreetingScene(localDate(2026, 1, 6, 12, 0), 'en')).toBe('afternoon')
    expect(resolveGreetingScene(localDate(2026, 1, 6, 17, 0), 'en')).toBe('evening')
    expect(resolveGreetingScene(localDate(2026, 1, 6, 22, 0), 'en')).toBe('night')
  })

  it('周六 / 周日节律', () => {
    expect(resolveGreetingScene(localDate(2026, 1, 3, 10), 'en')).toBe('saturday')
    expect(resolveGreetingScene(localDate(2026, 1, 4, 10), 'en')).toBe('sunday')
  })
})

describe('pickGreetingVariant', () => {
  it('无名时永不抽到 named 条目', () => {
    for (const scene of GREETING_SCENES) {
      for (let i = 0; i < 30; i += 1) {
        const key = pickGreetingVariant(scene, {
          hasName: false,
          randomIndex: i
        })
        const meta = GREETING_POOL[scene].find(entry => entry.key === key)
        expect(meta?.named, `${scene} ${key}`).toBe(false)
      }
    }
  })

  it('候选多于 1 时永不抽到 lastKey', () => {
    for (const scene of GREETING_SCENES) {
      const unnamed = GREETING_POOL[scene].filter(entry => !entry.named)
      if (unnamed.length < 2) {
        continue
      }
      const lastKey = unnamed[0]!.key
      for (let i = 0; i < 40; i += 1) {
        const key = pickGreetingVariant(scene, {
          hasName: false,
          lastKey,
          randomIndex: i
        })
        expect(key).not.toBe(lastKey)
      }
    }
  })

  it('每场景至少 1 条 named=false', () => {
    for (const scene of GREETING_SCENES) {
      const unnamed = GREETING_POOL[scene].filter(entry => !entry.named)
      expect(unnamed.length, scene).toBeGreaterThanOrEqual(1)
    }
  })
})

describe('getCalendarGreeting', () => {
  it('有称呼带名条目正确代入', () => {
    const result = getCalendarGreeting(testTranslateEn, {
      now: localDate(2026, 1, 6, 8),
      locale: 'en',
      preferredName: 'Alex',
      lastKey: null,
      // morning_1 named
      randomIndex: 0
    })
    expect(result.key).toBe('popup_greeting_morning_1')
    expect(result.text).toBe('Morning, Alex!')
  })

  it('无称呼不出现占位残留', () => {
    const result = getCalendarGreeting(testTranslateEn, {
      now: localDate(2026, 1, 6, 8),
      locale: 'en',
      lastKey: null,
      randomIndex: 0
    })
    expect(result.key).toBe('popup_greeting_morning_3')
    expect(result.text).not.toMatch(/\$1|\$NAME\$|\{name\}/)
    expect(result.text).toBe('Good morning! Had breakfast?')
  })

  it('空白称呼视为无名', () => {
    const result = getCalendarGreeting(testTranslateEn, {
      now: localDate(2026, 1, 6, 8),
      locale: 'en',
      preferredName: '   ',
      lastKey: null,
      randomIndex: 0
    })
    expect(result.key).toBe('popup_greeting_morning_3')
  })
})

describe('文案池长度守卫', () => {
  it('messages.json 去 {name}/$NAME$ 后 zh≤13 / en≤34', () => {
    const enPath = join(import.meta.dirname, '../../../public/_locales/en/messages.json')
    const zhPath = join(import.meta.dirname, '../../../public/_locales/zh_CN/messages.json')
    const enCatalog = JSON.parse(readFileSync(enPath, 'utf8')) as Record<
      string,
      { message: string }
    >
    const zhCatalog = JSON.parse(readFileSync(zhPath, 'utf8')) as Record<
      string,
      { message: string }
    >

    for (const scene of GREETING_SCENES) {
      for (const entry of GREETING_POOL[scene]) {
        const enRaw = enCatalog[entry.key]?.message
        const zhRaw = zhCatalog[entry.key]?.message
        expect(enRaw, entry.key).toBeTypeOf('string')
        expect(zhRaw, entry.key).toBeTypeOf('string')
        const enLen = enRaw!.replace(/\$NAME\$/gi, '').length
        const zhLen = zhRaw!.replace(/\$NAME\$/gi, '').length
        expect(zhLen, `zh ${entry.key}`).toBeLessThanOrEqual(13)
        expect(enLen, `en ${entry.key}`).toBeLessThanOrEqual(34)
      }
    }
  })
})
