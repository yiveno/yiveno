import { STORAGE_KEYS } from '@yiveno/types'
/**
 * 登录态校验时间戳（chrome.storage.session）。
 * 批 D：从已删的 auth-session-revalidate 抽出；device 路径仍用 mark / clear / 节流。
 */

/** chrome.storage.session：上次成功/完成校验的时间戳（ms）。 */
export const AUTH_LAST_VALIDATED_AT_KEY = STORAGE_KEYS.AUTH_LAST_VALIDATED_AT

/** chrome.storage.session：上次成功 refresh 的时间戳（legacy 残留键，启动时一并清）。 */
export const AUTH_LAST_REFRESHED_AT_KEY = STORAGE_KEYS.AUTH_LAST_REFRESHED_AT

/** 两次完整校验最小间隔。 */
export const AUTH_REVALIDATE_MIN_INTERVAL_MS = 5 * 60 * 1000

/** 允许的时钟超前抖动；超过则强制再校验。 */
export const AUTH_CLOCK_SKEW_TOLERANCE_MS = 60_000

/** 清除校验时间戳（handoff / 退出后强制下次校验）。 */
export async function clearAuthValidationTimestamp(): Promise<void> {
  await chrome.storage.session.remove([AUTH_LAST_VALIDATED_AT_KEY, AUTH_LAST_REFRESHED_AT_KEY])
}

/** 标记刚刚完成一次成功校验。 */
export async function markAuthValidatedNow(): Promise<void> {
  await chrome.storage.session.set({ [AUTH_LAST_VALIDATED_AT_KEY]: Date.now() })
}

/** 是否已到节流窗口，需要再次网络校验。 */
export async function shouldRevalidateAuthSession(): Promise<boolean> {
  const result = await chrome.storage.session.get(AUTH_LAST_VALIDATED_AT_KEY)
  const last = result[AUTH_LAST_VALIDATED_AT_KEY]
  if (typeof last !== 'number' || !Number.isFinite(last)) {
    return true
  }
  const now = Date.now()
  // 未来时间戳超过抖动容限 → 强制再校验（不把节流窗拉长）
  if (last - now > AUTH_CLOCK_SKEW_TOLERANCE_MS) {
    return true
  }
  return now - last >= AUTH_REVALIDATE_MIN_INTERVAL_MS
}
