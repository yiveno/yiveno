import { describe, expect, it } from 'vitest'

import { createTextExcerptMemoryItem } from '@/core/memory/create-memory-item'
import {
  buildCaptureEchoPresentation,
  ECHO_AUTO_COLLAPSE_MS,
  planCaptureEchoUi,
  remainingEchoCollapseMs,
  truncateCaptureEchoPreview
} from '@/core/recall/capture-echo-presentation'
import { toolbarHideDelayAfterEchoMs } from '@/core/recall/capture-echo-ui'
import type { CaptureEchoHit } from '@/core/recall/resolve-capture-echo'

const OWNER = '11111111-1111-4111-8111-111111111111'
const PROFILE = '22222222-2222-4222-8222-222222222222'
const NOW_MS = Date.parse('2026-12-07T12:00:00.000Z')

const t = (key: string, subs?: string | string[]): string => {
  const s = Array.isArray(subs) ? subs : subs != null ? [subs] : []
  if (key === 'relative_time_just_now') return '刚刚'
  if (key === 'relative_time_minutes_ago') return `${s[0]} 分钟前`
  if (key === 'relative_time_hours_ago') return `${s[0]} 小时前`
  if (key === 'relative_time_days_ago') return `${s[0]} 天前`
  if (key === 'relative_time_month_day') return `${s[0]}月${s[1]}日`
  if (key === 'relative_time_year_month_day') return `${s[0]}年${s[1]}月${s[2]}日`
  if (key === 'relative_time_yesterday') return `昨天 ${s[0]}`
  if (key === 'relative_time_day_before_yesterday') return `前天 ${s[0]}`
  return key
}

function hitWithNote(): CaptureEchoHit {
  const item = createTextExcerptMemoryItem({
    ownerId: OWNER,
    sourceLocalProfileId: PROFILE,
    now: () => '2026-09-07T12:00:00.000Z',
    payload: {
      selectedText: 'Cloudflare Workers quota limits',
      sourceUrl: 'https://example.com/a',
      pageTitle: 'Docs',
      domain: 'example.com'
    },
    clues: { note: '注意它的配额坑，别踩 Workers 限流' }
  })
  return {
    item,
    tier: 0,
    matchedTermCount: 2,
    noteFullMatch: true
  }
}

describe('capture-echo-presentation', () => {
  it('命中且存后窗口仍开 → show；窗口已过或无命中 → 丢弃', () => {
    const presentation = buildCaptureEchoPresentation(hitWithNote(), {
      t,
      nowMs: NOW_MS,
      locale: 'zh-CN'
    })
    expect(presentation).not.toBeNull()
    expect(presentation?.hasNote).toBe(true)
    expect(presentation?.preview).toContain('配额')

    expect(
      planCaptureEchoUi({
        savedWindowOpen: true,
        presentation
      })
    ).toEqual({ show: true, presentation })

    expect(
      planCaptureEchoUi({
        savedWindowOpen: true,
        presentation: null
      })
    ).toEqual({ show: false })

    expect(
      planCaptureEchoUi({
        savedWindowOpen: false,
        presentation
      })
    ).toEqual({ show: false })
  })

  it('超长预览截断', () => {
    const long = 'a'.repeat(200)
    expect(truncateCaptureEchoPreview(long, 40).endsWith('…')).toBe(true)
    expect(truncateCaptureEchoPreview(long, 40).length).toBeLessThanOrEqual(40)
  })

  it('回响自动收起默认 6000ms；暂停后按剩余时间继续', () => {
    expect(ECHO_AUTO_COLLAPSE_MS).toBe(6000)
    expect(
      remainingEchoCollapseMs({
        nowMs: 1_000,
        deadlineMs: 1_000 + 4_500
      })
    ).toBe(4_500)
    expect(
      remainingEchoCollapseMs({
        nowMs: 10_000,
        deadlineMs: 9_000
      })
    ).toBe(0)
    expect(
      remainingEchoCollapseMs({
        nowMs: 0,
        deadlineMs: null
      })
    ).toBe(ECHO_AUTO_COLLAPSE_MS)
  })

  it('回响展示后工具条收起延迟与回响剩余同拍', () => {
    expect(toolbarHideDelayAfterEchoMs(ECHO_AUTO_COLLAPSE_MS)).toBe(6000)
    expect(toolbarHideDelayAfterEchoMs(4500)).toBe(4500)
    expect(toolbarHideDelayAfterEchoMs(-1)).toBe(0)
  })
})
