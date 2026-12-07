/**
 * AppHoverTip：title 与 hint 相同时只保留 title，避免气泡重复同一文案。
 */
export function resolvePageContextHoverTip(
  title: string,
  hint: string
): {
  title: string
  hint: string
} {
  const trimmedTitle = title.trim()
  const trimmedHint = hint.trim()
  if (!trimmedTitle) {
    return { title: '', hint: '' }
  }
  if (!trimmedHint || trimmedHint === trimmedTitle) {
    return { title: trimmedTitle, hint: '' }
  }
  return { title: trimmedTitle, hint: trimmedHint }
}
