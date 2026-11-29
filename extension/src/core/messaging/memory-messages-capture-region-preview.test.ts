import { describe, expect, it } from 'vitest'

import { parseCaptureRegionPreviewPayload } from '@/core/messaging/memory-messages'

describe('parseCaptureRegionPreviewPayload', () => {
  const validPayload = {
    rect: { x: 10, y: 20, width: 100, height: 80 },
    viewport: { width: 1280, height: 720 },
    devicePixelRatio: 2,
    expectedUrl: 'https://example.com/article'
  }

  it('合法载荷通过', () => {
    expect(parseCaptureRegionPreviewPayload(validPayload)).toEqual(validPayload)
  })

  it('可带 windowId', () => {
    expect(
      parseCaptureRegionPreviewPayload({
        ...validPayload,
        windowId: 1
      })
    ).toMatchObject({
      ...validPayload,
      windowId: 1
    })
  })

  it('缺 expectedUrl 拒绝', () => {
    const { expectedUrl: _omit, ...rest } = validPayload
    expect(() => parseCaptureRegionPreviewPayload(rest)).toThrow()
  })

  it('缺 rect 拒绝', () => {
    const { rect: _omit, ...rest } = validPayload
    expect(() => parseCaptureRegionPreviewPayload(rest)).toThrow()
  })

  it('rect 宽高非法拒绝', () => {
    expect(() =>
      parseCaptureRegionPreviewPayload({
        ...validPayload,
        rect: { x: 0, y: 0, width: 0, height: 10 }
      })
    ).toThrow()
  })
})
