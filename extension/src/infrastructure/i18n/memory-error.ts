import type { MemoryErrorCode } from '@/core/messaging/memory-messages'
import type { MessageKey } from '@/infrastructure/i18n/message-keys'
import { t } from '@/infrastructure/i18n/t'

const MEMORY_ERROR_MESSAGE_KEYS: Record<MemoryErrorCode, MessageKey> = {
  MEMORY_NOT_FOUND: 'error_memory_not_found',
  MEMORY_OPERATION_FAILED: 'error_memory_operation_failed',
  MEMORY_NOTE_TOO_LONG: 'error_memory_note_too_long',
  CAPTURE_UNSAVABLE_PAGE: 'error_capture_unsavable_page',
  CAPTURE_EMPTY_SELECTION: 'error_capture_empty_selection',
  BOOKMARK_SYNC_DISABLED: 'error_bookmark_sync_disabled',
  DETAIL_EXPORT_INVALID_COUNT: 'error_detail_export_invalid_count',
  DETAIL_EXPORT_ITEM_NOT_FOUND: 'error_detail_export_item_not_found',
  DETAIL_EXPORT_OPERATION_FAILED: 'error_detail_export_operation_failed',
  /** 悬停预览无截图：UI 走骨架，一般不 toast */
  PAGE_PREVIEW_NOT_FOUND: 'error_page_preview_not_found',
  EXCERPT_MEDIA_REF_NOT_FOUND: 'error_excerpt_media_ref_not_found',
  EXCERPT_MEDIA_REF_NOT_RETRYABLE: 'error_excerpt_media_ref_not_retryable',
  EXCERPT_MEDIA_REPAIR_BUSY: 'error_excerpt_media_repair_busy'
}

/** 将 Memory errorCode 转为用户可见文案。 */
export function tMemoryError(errorCode: MemoryErrorCode): string {
  return t(MEMORY_ERROR_MESSAGE_KEYS[errorCode])
}
