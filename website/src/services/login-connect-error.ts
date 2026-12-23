/**
 * Connect 失败码 → 用户文案键。
 * 未装扩展 / API 不可达 / 意图过期 / 交接失败须分流，禁止一律「请安装」。
 */

import type { WebsiteMessageKey } from '../i18n/en'

/** Worker / handoff / probe 失败码（与 registerAndHandoff 返回的 error 对齐） */
export type ConnectFailureCode =
  | 'extension_unreachable' // STATUS_PROBE / sendMessage 不可达（常=未装或 ID 错）
  | 'api_unreachable' // device-register 等网络失败（Worker 未就绪 / 断网）
  | 'missing_connect_pending' // OAuth 回跳丢了 extension_id
  | 'missing_extension_id' // handoff 时 pending 已空
  | 'account_mismatch' // 扩展已是其它账号
  | 'handoff_failed' // 已 register 但 handoff 失败
  | 'device_token_rejected' // 扩展拒收票
  | 'user_id_mismatch'
  | 'failed' // 笼统失败

export function normalizeConnectFailureCode(raw: string | null | undefined): ConnectFailureCode {
  const trimmed = (raw || '').trim()
  switch (trimmed) {
    case 'extension_unreachable':
    case 'api_unreachable':
    case 'missing_connect_pending':
    case 'missing_extension_id':
    case 'account_mismatch':
    case 'handoff_failed':
    case 'device_token_rejected':
    case 'user_id_mismatch':
      return trimmed
    default:
      return 'failed'
  }
}

/** 映射到 i18n 键（account_mismatch 走专用键）。 */
export function connectFailureMessageKey(raw: string | null | undefined): WebsiteMessageKey {
  const code = normalizeConnectFailureCode(raw)
  if (code === 'account_mismatch') {
    return 'login.error.connectAccountMismatch'
  }
  if (code === 'extension_unreachable') {
    return 'login.error.connectUnreachable'
  }
  if (code === 'api_unreachable') {
    return 'login.error.connectApiUnreachable'
  }
  if (code === 'missing_connect_pending' || code === 'missing_extension_id') {
    return 'login.error.connectExpired'
  }
  return 'login.error.connectFailed'
}
