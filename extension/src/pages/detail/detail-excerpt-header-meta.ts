/**
 * Detail 摘录页头二级信息：捕获方式文案 key（纯函数）。
 */
import type { TextExcerptCaptureKind } from '@/core/memory/text-excerpt-source'

/** 录入方式 → i18n key（缺项不占位由调用方 v-if）。 */
export function resolveDetailCaptureKindLabelKey(
  kind: TextExcerptCaptureKind | null | undefined
):
  | 'detail_capture_kind_selection'
  | 'detail_capture_kind_manual'
  | 'detail_capture_kind_screenshot'
  | 'detail_capture_kind_auto_extract'
  | null {
  switch (kind) {
    case 'selection':
      return 'detail_capture_kind_selection'
    case 'manual':
      return 'detail_capture_kind_manual'
    case 'screenshot':
      return 'detail_capture_kind_screenshot'
    case 'auto_extract':
      return 'detail_capture_kind_auto_extract'
    default:
      return null
  }
}
