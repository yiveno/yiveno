/**
 * Review「打开 AI 设置」重入守卫与失败 toast key（纯函数）。
 */

export const REVIEW_OPEN_AI_SETTINGS_FAILED_KEY = 'error_open_settings' as const

/** busy 时禁止重入。 */
export function shouldSkipOpenAiSettings(opening: boolean): boolean {
  return opening
}
