/**
 * 称呼（preferredName）归一化与上限。
 * 账号资料字段；空串=无称呼；禁止用 displayName / 用户名兜底。
 */

/** 称呼最大字符数（trim 后）。 */
export const PREFERRED_NAME_MAX_LENGTH = 20

/**
 * 归一化称呼：trim；纯空白 → 空串；超长截断。
 */
export function normalizePreferredName(raw: unknown): string {
  if (typeof raw !== 'string') {
    return ''
  }
  const trimmed = raw.trim()
  if (!trimmed) {
    return ''
  }
  return trimmed.length > PREFERRED_NAME_MAX_LENGTH
    ? trimmed.slice(0, PREFERRED_NAME_MAX_LENGTH)
    : trimmed
}
