/**
 * Worker ↔ 扩展跨端错误码单点（响应 body.error / WorkerApiError.code）。
 * 闭集供契约测与两侧 import；业务分支应引用本常量，禁止再抄裸字符串副本。
 */

export const WORKER_ERROR_CODES = {
  ANONYMOUS_NOT_ALLOWED: 'anonymous_not_allowed',
  TRIAL_TOKEN_NOT_ALLOWED: 'trial_token_not_allowed',
  INVALID_TOKEN: 'invalid_token',
  AUTH_UNAVAILABLE: 'auth_unavailable',
  AUTH_UNREACHABLE: 'auth_unreachable',
  AUTH_REQUIRED: 'auth_required',
  QUOTA_EXCEEDED: 'quota_exceeded',
  MEDIA_QUOTA_EXCEEDED: 'media_quota_exceeded',
  INVALID_JSON: 'invalid_json',
  INVALID_PAYLOAD: 'invalid_payload',
  INVALID_BODY: 'invalid_body',
  INVALID_NAME: 'invalid_name',
  NOT_FOUND: 'not_found',
  FORBIDDEN_ORIGIN: 'forbidden_origin',
  DEVICE_REGISTER_FAILED: 'device_register_failed',
  DEVICE_REVOKE_FAILED: 'device_revoke_failed',
  DEVICE_RENAME_FAILED: 'device_rename_failed',
  DEVICE_LIMIT_REACHED: 'device_limit_reached',
  TRIAL_TOKEN_ISSUE_FAILED: 'trial_token_issue_failed',
  EMBED_FAILED: 'embed_failed',
  HOSTED_COMPLETE_FAILED: 'hosted_complete_failed',
  ACCOUNT_MISMATCH: 'account_mismatch',
  CAPTCHA_REQUIRED: 'captcha_required',
  CAPTCHA_FAILED: 'captcha_failed',
  PRO_REQUIRED: 'pro_required'
} as const

export type WorkerErrorCode = (typeof WORKER_ERROR_CODES)[keyof typeof WORKER_ERROR_CODES]

/** 全部错误码闭集 */
export const WORKER_ERROR_CODE_VALUES: readonly WorkerErrorCode[] = Object.freeze(
  Object.values(WORKER_ERROR_CODES)
)
