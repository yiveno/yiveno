/**
 * 订阅 Getting Started 标签开闭相关事件（create / remove / 相关 update）。
 * 供 Side Panel 同屏避让首存引导；chrome.tabs 仅本层调用。
 */

/** tab 更新中可能影响 GS 开闭判定的变更字段。 */
export type GettingStartedTabChangeInfo = {
  url?: string
  status?: string
}

/**
 * 是否因 tab 更新而值得刷新 GS 开闭态。
 * 与 Side Panel 原逻辑一致：url 变化、当前即 GS url、或加载 complete。
 */
export function shouldRefreshGettingStartedOnTabUpdated(
  changeInfo: GettingStartedTabChangeInfo,
  tabUrl: string | undefined
): boolean {
  const urlChanged = typeof changeInfo.url === 'string'
  const isGettingStartedUrl = typeof tabUrl === 'string' && tabUrl.includes('getting-started.html')
  const loadComplete = changeInfo.status === 'complete'
  return urlChanged || isGettingStartedUrl || loadComplete
}

/**
 * 订阅 GS 标签开闭相关事件。返回取消订阅函数。
 * @param onChange 刷新 GS 开闭态；created/removed 必回调；updated 经过滤。
 */
export function subscribeGettingStartedTabOpen(onChange: () => void): () => void {
  const handleCreated = (): void => {
    onChange()
  }

  const handleRemoved = (): void => {
    onChange()
  }

  const handleUpdated = (
    _tabId: number,
    changeInfo: GettingStartedTabChangeInfo,
    tab: chrome.tabs.Tab
  ): void => {
    if (!shouldRefreshGettingStartedOnTabUpdated(changeInfo, tab.url)) {
      return
    }
    onChange()
  }

  chrome.tabs.onCreated.addListener(handleCreated)
  chrome.tabs.onRemoved.addListener(handleRemoved)
  chrome.tabs.onUpdated.addListener(handleUpdated)

  return () => {
    chrome.tabs.onCreated.removeListener(handleCreated)
    chrome.tabs.onRemoved.removeListener(handleRemoved)
    chrome.tabs.onUpdated.removeListener(handleUpdated)
  }
}
