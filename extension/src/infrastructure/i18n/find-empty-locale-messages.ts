/**
 * i18n 门禁：locale messages 中 `message` 长度须 > 0。
 * 故意单空格前缀（如 Idle 链 en prefix）长度 > 0，不算空；
 * `""` 会让 `t()` / `chrome.i18n.getMessage` 视同缺 key 并刷 warn。
 */

export type LocaleMessageEntry = {
  message?: unknown
}

/** 返回 message 缺失或长度为 0 的 key（排序）。 */
export function findEmptyLocaleMessages(messages: Record<string, LocaleMessageEntry>): string[] {
  const empty: string[] = []
  for (const [key, entry] of Object.entries(messages)) {
    if (typeof entry?.message !== 'string' || entry.message.length === 0) {
      empty.push(key)
    }
  }
  return empty.sort()
}
