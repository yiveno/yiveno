/**
 * 框选保存 SW 入口：右键菜单 / region_capture 命令共用。
 * 向 tab 发 START_REGION_CAPTURE；无接收端时注入划词脚本再重发一次。
 * 本路径禁止 sidePanel.open / permissions.request。
 */

import { flashActionBadge } from '@/infrastructure/browser/action-badge'
import { isSavablePageUrl } from '@/infrastructure/browser/active-tab-reader'
import {
  ensureSelectionToolbarContentScript,
  notifySelectionToolbarError
} from '@/infrastructure/browser/selection-toolbar-command'
import { logger } from '@/infrastructure/logging/logger'

const START_REGION_CAPTURE_MESSAGE = {
  scope: 'content' as const,
  type: 'START_REGION_CAPTURE' as const
}

async function sendStartRegionCapture(tabId: number): Promise<boolean> {
  try {
    const response = await chrome.tabs.sendMessage(tabId, START_REGION_CAPTURE_MESSAGE)
    return (
      typeof response === 'object' &&
      response !== null &&
      'ok' in response &&
      (response as { ok: unknown }).ok === true
    )
  } catch (error) {
    logger.warn('RegionCapture', 'START_REGION_CAPTURE 未送达', {
      tabId,
      error: error instanceof Error ? error.message : String(error)
    })
    return false
  }
}

/**
 * 对指定 tab 启动框选浮层。
 * 不可存页：闪 badge error + notifySelectionToolbarError（无接收端则只闪 badge）。
 */
export async function startRegionCaptureForTab(tab: chrome.tabs.Tab): Promise<void> {
  const tabId = tab.id
  const url = tab.url
  if (tabId === undefined || !url) {
    await flashActionBadge('error')
    return
  }

  if (!isSavablePageUrl(url)) {
    const shown = await notifySelectionToolbarError(tabId, 'CAPTURE_UNSAVABLE_PAGE')
    if (!shown) {
      await flashActionBadge('error')
    }
    return
  }

  let ok = await sendStartRegionCapture(tabId)
  if (!ok) {
    const injected = await ensureSelectionToolbarContentScript(tabId)
    if (injected) {
      ok = await sendStartRegionCapture(tabId)
    }
  }

  if (!ok) {
    logger.warn('RegionCapture', '框选启动失败（注入后仍无接收端）', { tabId })
    await flashActionBadge('error')
  }
}
