/**
 * Detail 摘录页头：捕获方式 key。
 */
import { describe, expect, it } from 'vitest'

import { resolveDetailCaptureKindLabelKey } from '@/pages/detail/detail-excerpt-header-meta'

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
