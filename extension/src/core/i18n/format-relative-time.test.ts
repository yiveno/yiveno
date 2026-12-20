/**
 * 相对时间各档边界（刚 / 分 / 时 / 昨天 / 前天 / 天前 / 日期 / 跨年）。
 */
import { describe, expect, it } from 'vitest'

import { formatRelativeTime } from '@/core/i18n/format-relative-time'
import type { TranslateFn } from '@/core/i18n/translate'

const tZh: TranslateFn = (key, subs) => {
  const s = Array.isArray(subs) ? subs : subs != null ? [subs] : []
  switch (key) {
    case 'relative_time_just_now':
      return '刚刚'
    case 'relative_time_minutes_ago':
      return `${s[0]} 分钟前`
    case 'relative_time_hours_ago':
      return `${s[0]} 小时前`
    case 'relative_time_yesterday':
      return `昨天 ${s[0]}`
    case 'relative_time_day_before_yesterday':
      return `前天 ${s[0]}`
    case 'relative_time_days_ago':
      return `${s[0]} 天前`
    case 'relative_time_month_day':
      return `${s[0]}月${s[1]}日`
    case 'relative_time_year_month_day':
      return `${s[0]}年${s[1]}月${s[2]}日`
    default:
      return key
  }
}

const tEn: TranslateFn = (key, subs) => {
  const s = Array.isArray(subs) ? subs : subs != null ? [subs] : []
  switch (key) {
    case 'relative_time_just_now':
      return 'just now'
    case 'relative_time_minutes_ago':
      return `${s[0]}m ago`
    case 'relative_time_hours_ago':
      return `${s[0]}h ago`
    case 'relative_time_yesterday':
      return `Yesterday ${s[0]}`
    case 'relative_time_day_before_yesterday':
      return `2 days ago ${s[0]}`
    case 'relative_time_days_ago':
      return `${s[0]} days ago`
    case 'relative_time_month_day':
      return `${s[0]}/${s[1]}`
    case 'relative_time_year_month_day':
      return `${s[0]}-${s[1]}-${s[2]}`
    default:
      return key
  }
}

describe('formatRelativeTime', () => {
  const now = new Date(2026, 11, 21, 15, 30, 0) // 本地 2026-12-21 15:30

  it('无效 / 未来 → null', () => {
    expect(formatRelativeTime('', { t: tZh, locale: 'zh-CN', now })).toBeNull()
    expect(formatRelativeTime('nope', { t: tZh, locale: 'zh-CN', now })).toBeNull()
    expect(
      formatRelativeTime(new Date(2026, 11, 21, 16, 0, 0).toISOString(), {
        t: tZh,
        locale: 'zh-CN',
        now
      })
    ).toBeNull()
  })

  it('zh：刚刚 / 分钟 / 今天小时', () => {
    expect(
      formatRelativeTime(new Date(2026, 11, 21, 15, 29, 30).toISOString(), {
        t: tZh,
        locale: 'zh-CN',
        now
      })?.relative
    ).toBe('刚刚')
    expect(
      formatRelativeTime(new Date(2026, 11, 21, 15, 10, 0).toISOString(), {
        t: tZh,
        locale: 'zh-CN',
        now
      })?.relative
    ).toBe('20 分钟前')
    expect(
      formatRelativeTime(new Date(2026, 11, 21, 12, 30, 0).toISOString(), {
        t: tZh,
        locale: 'zh-CN',
        now
      })?.relative
    ).toBe('3 小时前')
  })

  it('zh：昨天 / 前天 / 一周内天前', () => {
    expect(
      formatRelativeTime(new Date(2026, 11, 20, 9, 5, 0).toISOString(), {
        t: tZh,
        locale: 'zh-CN',
        now
      })?.relative
    ).toBe('昨天 09:05')
    expect(
      formatRelativeTime(new Date(2026, 11, 19, 18, 0, 0).toISOString(), {
        t: tZh,
        locale: 'zh-CN',
        now
      })?.relative
    ).toBe('前天 18:00')
    expect(
      formatRelativeTime(new Date(2026, 11, 17, 10, 0, 0).toISOString(), {
        t: tZh,
        locale: 'zh-CN',
        now
      })?.relative
    ).toBe('4 天前')
  })

  it('zh：一周以上月日；跨年带年；absolute 非空', () => {
    const weekPlus = formatRelativeTime(new Date(2026, 10, 1, 8, 0, 0).toISOString(), {
      t: tZh,
      locale: 'zh-CN',
      now
    })
    expect(weekPlus?.relative).toBe('11月1日')
    expect(weekPlus?.absolute.length).toBeGreaterThan(0)

    const crossYear = formatRelativeTime(new Date(2025, 5, 3, 8, 0, 0).toISOString(), {
      t: tZh,
      locale: 'zh-CN',
      now
    })
    expect(crossYear?.relative).toBe('2025年6月3日')
  })

  it('en：just now / Xm / Xh / Yesterday', () => {
    expect(
      formatRelativeTime(new Date(2026, 11, 21, 15, 29, 40).toISOString(), {
        t: tEn,
        locale: 'en',
        now
      })?.relative
    ).toBe('just now')
    expect(
      formatRelativeTime(new Date(2026, 11, 21, 15, 0, 0).toISOString(), {
        t: tEn,
        locale: 'en',
        now
      })?.relative
    ).toBe('30m ago')
    expect(
      formatRelativeTime(new Date(2026, 11, 20, 8, 15, 0).toISOString(), {
        t: tEn,
        locale: 'en',
        now
      })?.relative
    ).toBe('Yesterday 08:15')
  })
})
