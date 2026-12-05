/** Vite alias：@/infrastructure/browser/browser-online */
export function readBrowserOnline(): boolean {
  return true
}

export function shouldOmitClueLlmCompleterWhenBrowserOffline(_online?: boolean): boolean {
  return false
}
