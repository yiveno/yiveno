/**
 * Detail 摘录页头二级信息：捕获方式文案 key / 纯 icon + 创建/更新时间去重（纯函数）。
 */
import type { TextExcerptCaptureKind } from '@/core/memory/text-excerpt-source'
import type { AppIconName } from '@/ui/icons/icon-paths'

/** 录入方式 → i18n key（纯 icon 的 title/aria；缺项不占位由调用方 v-if）。 */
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

/**
 * 录入方式 → 页头/卡脚纯 icon（可见文案禁出；title/aria 走 label key）。
 * selection=highlighter · manual=keyboard · screenshot=image · auto_extract=sparkles。
 */
export function resolveDetailCaptureKindIcon(
  kind: TextExcerptCaptureKind | null | undefined
): AppIconName | null {
  switch (kind) {
    case 'selection':
      return 'highlighter'
    case 'manual':
      return 'keyboard'
    case 'screenshot':
      return 'image'
    case 'auto_extract':
      return 'sparkles'
    default:
      return null
  }
}

/**
 * 创建与最后编辑是否视为不同（同刻只显示创建时间）。
 */
export function shouldShowDetailMetaUpdatedAt(
  createdAtIso: string | null | undefined,
  updatedAtIso: string | null | undefined
): boolean {
  const created = createdAtIso?.trim()
  const updated = updatedAtIso?.trim()
  if (!created || !updated) {
    return false
  }
  const createdMs = Date.parse(created)
  const updatedMs = Date.parse(updated)
  if (Number.isNaN(createdMs) || Number.isNaN(updatedMs)) {
    return created !== updated
  }
  return updatedMs !== createdMs
}
