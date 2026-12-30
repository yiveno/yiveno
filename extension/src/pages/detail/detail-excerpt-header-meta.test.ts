/**
 * Detail 摘录页头：捕获方式 key / 纯 icon + 创建/更新时间去重。
 */
import { describe, expect, it } from 'vitest'

import {
  resolveDetailCaptureKindIcon,
  resolveDetailCaptureKindLabelKey,
  shouldShowDetailMetaUpdatedAt
} from '@/pages/detail/detail-excerpt-header-meta'

describe('resolveDetailCaptureKindLabelKey', () => {
  it('四类捕获方式各映射独立 key；未知 null', () => {
    expect(resolveDetailCaptureKindLabelKey('selection')).toBe('detail_capture_kind_selection')
    expect(resolveDetailCaptureKindLabelKey('manual')).toBe('detail_capture_kind_manual')
    expect(resolveDetailCaptureKindLabelKey('screenshot')).toBe('detail_capture_kind_screenshot')
    expect(resolveDetailCaptureKindLabelKey('auto_extract')).toBe(
      'detail_capture_kind_auto_extract'
    )
    expect(resolveDetailCaptureKindLabelKey(null)).toBeNull()
    expect(resolveDetailCaptureKindLabelKey(undefined)).toBeNull()
  })
})

describe('resolveDetailCaptureKindIcon', () => {
  it('四类捕获方式各映射独立 icon；未知 null', () => {
    expect(resolveDetailCaptureKindIcon('selection')).toBe('highlighter')
    expect(resolveDetailCaptureKindIcon('manual')).toBe('keyboard')
    expect(resolveDetailCaptureKindIcon('screenshot')).toBe('image')
    expect(resolveDetailCaptureKindIcon('auto_extract')).toBe('sparkles')
    expect(resolveDetailCaptureKindIcon(null)).toBeNull()
    expect(resolveDetailCaptureKindIcon(undefined)).toBeNull()
  })
})

describe('shouldShowDetailMetaUpdatedAt', () => {
  it('缺侧或同刻 → false；不同刻 → true（与 Vault 悬浮卡同口径）', () => {
    const a = '2026-01-01T00:00:00.000Z'
    expect(shouldShowDetailMetaUpdatedAt(null, a)).toBe(false)
    expect(shouldShowDetailMetaUpdatedAt(a, null)).toBe(false)
    expect(shouldShowDetailMetaUpdatedAt(a, a)).toBe(false)
    expect(shouldShowDetailMetaUpdatedAt(a, '2026-01-02T10:00:00.000Z')).toBe(true)
  })
})
