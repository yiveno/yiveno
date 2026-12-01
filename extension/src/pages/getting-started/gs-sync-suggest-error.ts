/**
 * GS 同步建议开启失败 → 可见错误文案 key（纯函数）。
 */

/** response 不 ok 或抛错时用的 i18n key。 */
export const GS_SYNC_SUGGEST_FAILED_KEY = 'getting_started_sync_suggest_failed' as const

/** 是否应展示同步建议失败错误行。 */
export function shouldShowSyncSuggestError(responseOk: boolean): boolean {
  return !responseOk
}
