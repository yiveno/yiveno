import { focusOrOpenTab } from '@/infrastructure/browser/focus-or-open-tab'

const CHROME_BOOKMARKS_URL = 'chrome://bookmarks/' as const

/**
 * 打开 Chrome 书签管理器；失败静默（调用方只展示文字指引）。
 */
export async function openChromeBookmarkManager(): Promise<boolean> {
  try {
    const result = await focusOrOpenTab({
      targetUrl: CHROME_BOOKMARKS_URL,
      match: { kind: 'urlPatterns', patterns: 'chrome://bookmarks/*' },
      canKeepExistingUrl: current => current.href.startsWith('chrome://bookmarks')
    })
    return result.status !== 'failed'
  } catch {
    return false
  }
}
