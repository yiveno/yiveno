/**
 * 划词「用这段来找」点击埋点：合法 payload 写入；非法拒绝。
 */

import { beforeEach, describe, expect, it, vi } from 'vitest'

const recordMock = vi.hoisted(() => vi.fn())

vi.mock('@/infrastructure/analytics/selection-find-telemetry', () => ({
  recordSelectionFindClicked: recordMock
}))

import { handleSelectionFindClicked } from '@/background/handlers/selection-find-handler'

describe('handleSelectionFindClicked', () => {
  beforeEach(() => {
    recordMock.mockReset()
  })

  it('合法 payload selection → 写事件', () => {
    const response = handleSelectionFindClicked({ source: 'selection' })
    expect(response).toEqual({ ok: true })
    expect(recordMock).toHaveBeenCalledWith({ source: 'selection' })
  })

  it('合法 payload region_confirm → 写事件', () => {
    const response = handleSelectionFindClicked({ source: 'region_confirm' })
    expect(response).toEqual({ ok: true })
    expect(recordMock).toHaveBeenCalledWith({ source: 'region_confirm' })
  })

  it('非法 payload（缺 source）→ 拒绝且不写事件', () => {
    const response = handleSelectionFindClicked({})
    expect(response.ok).toBe(false)
    expect(recordMock).not.toHaveBeenCalled()
  })

  it('非法 payload（未知 source / 带文本字段仍因 enum 失败）→ 拒绝', () => {
    const response = handleSelectionFindClicked({
      source: 'saved_feedback',
      clue: 'should not be accepted'
    })
    expect(response.ok).toBe(false)
    expect(recordMock).not.toHaveBeenCalled()
  })
})
