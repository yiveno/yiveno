/**
 * 详情媒体失败文案：failureCode → i18n key（诚实分类）。
 */

import type { MemoryMediaFailureCode } from '@/application/memory/load-excerpt-media-display'
import type { MessageKey } from '@/infrastructure/i18n/message-keys'

/** failureCode → 用户可见文案 key。 */
export function excerptMediaFailureMessageKey(
  failureCode: MemoryMediaFailureCode | null | undefined
): MessageKey {
  switch (failureCode) {
    case 'auth_required':
      return 'detail_excerpt_media_fail_auth'
    case 'gone':
      return 'detail_excerpt_media_fail_gone'
    case 'http_not_auto_fetched':
      return 'detail_excerpt_media_fail_http'
    case 'unsupported_type':
      return 'detail_excerpt_media_fail_unsupported_type'
    case 'quota_exceeded':
      return 'detail_excerpt_media_fail_quota'
    case 'network_retryable':
      return 'detail_excerpt_media_fail_network'
    case 'size_exceeded':
      return 'detail_excerpt_media_fail_size'
    case 'dimension_exceeded':
      return 'detail_excerpt_media_fail_dimension'
    case 'encoded_too_large':
      return 'detail_excerpt_media_fail_encoded_too_large'
    case 'unsupported_protocol':
      return 'detail_excerpt_media_fail_protocol'
    case 'private_host':
      return 'detail_excerpt_media_fail_private_host'
    case 'redirect_limit':
      return 'detail_excerpt_media_fail_redirect'
    case 'decode_failed':
      return 'detail_excerpt_media_fail_decode'
    case 'too_many_images':
      return 'detail_excerpt_media_fail_too_many'
    default:
      return 'detail_excerpt_image_load_failed'
  }
}

/** failed 状态可点重试。 */
export function excerptMediaCanRetry(
  status: string,
  _failureCode?: MemoryMediaFailureCode | null
): boolean {
  return status === 'failed' || status === 'cloud_failed'
}

/** blocked_unsafe + http → 手动保存。 */
export function excerptMediaCanManualSave(
  status: string,
  failureCode: MemoryMediaFailureCode | null | undefined
): boolean {
  return status === 'blocked_unsafe' && failureCode === 'http_not_auto_fetched'
}
