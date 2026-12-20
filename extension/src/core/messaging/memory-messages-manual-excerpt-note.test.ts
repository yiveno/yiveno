/**
 * CAPTURE_MANUAL_TEXT_EXCERPT：可选 note 与划选摘录同口径（trim · max 500）。
 */
import { describe, expect, it } from 'vitest'
import { ZodError } from 'zod'

import { parseCaptureManualTextExcerptPayload } from '@/core/messaging/memory-messages'

describe('parseCaptureManualTextExcerptPayload · note', () => {
  it('接受 trim 后 note', () => {
    expect(
      parseCaptureManualTextExcerptPayload({
        text: 'manual body',
        note: '  keep later  '
      })
    ).toMatchObject({
      text: 'manual body',
      note: 'keep later'
    })
  })

  it('可省略 note', () => {
    expect(parseCaptureManualTextExcerptPayload({ text: 'manual body' })).toMatchObject({
      text: 'manual body'
    })
  })

  it('超 500 的 wire payload 被拒', () => {
    expect(() =>
      parseCaptureManualTextExcerptPayload({
        text: 'manual body',
        note: 'x'.repeat(501)
      })
    ).toThrow(ZodError)
  })

  it('接受可选 title（上限 80）', () => {
    expect(
      parseCaptureManualTextExcerptPayload({
        text: 'manual body',
        title: '  My title  '
      })
    ).toMatchObject({ text: 'manual body', title: 'My title' })
  })

  it('title 超 80 被拒', () => {
    expect(() =>
      parseCaptureManualTextExcerptPayload({
        text: 'manual body',
        title: 'x'.repeat(81)
      })
    ).toThrow(ZodError)
  })
})
