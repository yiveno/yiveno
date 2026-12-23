/**
 * device session storage 变更是否表示「仍有会话」（非退登清空）。
 * 仅 newValue 非空对象时才应触发称呼 / 权益远端拉取。
 */

/** newValue 是否为非空会话载荷（对象且至少有一个自有键）。 */
export function isDeviceSessionNewValuePresent(newValue: unknown): boolean {
  if (newValue === null || newValue === undefined) {
    return false
  }
  if (typeof newValue !== 'object') {
    return false
  }
  return Object.keys(newValue as Record<string, unknown>).length > 0
}
