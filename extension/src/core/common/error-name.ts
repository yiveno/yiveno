/**
 * 跨 realm 安全提取 Error / DOMException 名（Error.isError · Chrome 134+）。
 */

/** 未知抛出值 → 短错误名；非 Error 返回兜底 `Error`。 */
export function errorNameOf(error: unknown, fallback = 'Error'): string {
  if (Error.isError(error)) {
    const name = error.name.trim()
    return name.length > 0 ? name : fallback
  }
  if (
    error &&
    typeof error === 'object' &&
    typeof (error as { name?: unknown }).name === 'string'
  ) {
    const name = String((error as { name: string }).name).trim()
    return name.length > 0 ? name : fallback
  }
  return fallback
}
