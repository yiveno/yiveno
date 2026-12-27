/**
 * 登录工具意图 / Connect pending 的 sessionStorage 定版 TTL。
 * 须扛过 Google/Microsoft OAuth 离页；过短会误伤正常回跳，过长会留下陈旧接通参数。
 */

/** 30 分钟（定版） */
export const AUTH_INTENT_TTL_MS = 30 * 60 * 1000

/** 是否仍在 TTL 内；`savedAtMs` 非法视为过期。 */
export function isAuthIntentFresh(savedAtMs: number, nowMs: number = Date.now()): boolean {
  if (!Number.isFinite(savedAtMs) || savedAtMs <= 0) return false
  return nowMs - savedAtMs < AUTH_INTENT_TTL_MS
}
