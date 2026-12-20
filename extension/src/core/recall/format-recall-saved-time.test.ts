import { describe, expect, it } from 'vitest'

import { formatRecallSavedTime } from '@/core/recall/format-recall-saved-time'
import type { TranslateFn } from '@/core/i18n/translate'

const t: TranslateFn = (key, subs) => {
  const s = Array.isArray(subs) ? subs : subs != null ? [subs] : []
  if (key === 'relative_time_just_now') return 'just now'
  if (key === 'relative_time_days_ago') return `${s[0]} days ago`
  if (key === 'relative_time_month_day') return `${s[0]}/${s[1]}`
  return key
}

describe('formatRecallSavedTime', () => {
  const nowMs = Date.parse('2026-08-27T12:00:00.000Z')

  it('无效 ISO 返回 null', () => {
    expect(formatRecallSavedTime('', { nowMs, t })).toBeNull()
    expect(formatRecallSavedTime('not-a-date', { nowMs, t })).toBeNull()
  })

  it('委托共享相对时间；absolute 非空', () => {
    const labels = formatRecallSavedTime('2026-08-27T11:59:30.000Z', {
      nowMs,
      t,
      locale: 'en'
    })
    expect(labels?.relative).toBe('just now')
    expect(labels?.absolute.length).toBeGreaterThan(0)
  })

  it('数天前走 days_ago key', () => {
    const labels = formatRecallSavedTime('2026-08-23T12:00:00.000Z', { nowMs, t, locale: 'en' })
    expect(labels?.relative).toBe('4 days ago')
  })
})
