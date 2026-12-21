/**
 * Chrome Side Panel（Recall 主壳 R-shell）。
 *
 * - **Service Worker**：`openRecallSidePanel`（划词等经 `OPEN_RECALL_SHELL`；须在手势链上尽快调用，禁止先 await bootstrap/storage）
 * - **扩展页**：`openRecallSidePanelFromExtensionPage`（Getting Started 等按钮须本页直调；经 SW 会丢用户手势）
 *
 * 直用 `@types/chrome` 原生 `chrome.sidePanel`（Chrome 114+）。
 */

import { flowFail, flowOk, flowStart } from '@/infrastructure/logging/flow-log'
import { logger } from '@/infrastructure/logging/logger'

/** 打开 Side Panel 时可选的窗口/标签上下文（来自用户手势链）。 */
export interface OpenRecallSidePanelOptions {
  /** 优先：当前标签（content script 消息常带） */
  tabId?: number
  /** 次选：窗口 id（扩展页 / 无 tab 时） */
  windowId?: number
}

/**
 * 幂等：点工具栏图标打开 Side Panel（须无 action.default_popup）。
 * install / 每次 SW 启动均可调用。
 */
export async function ensureSidePanelOpensOnActionClick(): Promise<void> {
  const startedAt = flowStart('SidePanel', '配置 openPanelOnActionClick')
  try {
    await chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true })
    flowOk('SidePanel', '配置 openPanelOnActionClick', startedAt, { openPanelOnActionClick: true })
  } catch (error) {
    flowFail('SidePanel', '配置 openPanelOnActionClick', startedAt, error)
    logger.error(
      'SidePanel',
      'setPanelBehavior 失败（工具栏图标路径可能不可用；扩展页仍可本页直调 open）',
      error
    )
  }
}

/**
 * 打开/聚焦 Recall Side Panel。
 * 优先 tabId → 显式 windowId → `WINDOW_ID_CURRENT`（禁止先 await getCurrent，以免丢用户手势）。
 */
export async function openRecallSidePanel(options: OpenRecallSidePanelOptions = {}): Promise<void> {
  const startedAt = flowStart('SidePanel', '打开 Recall 主壳')

  try {
    if (typeof options.tabId === 'number') {
      await chrome.sidePanel.open({ tabId: options.tabId })
      flowOk('SidePanel', '打开 Recall 主壳', startedAt, { via: 'tabId', tabId: options.tabId })
      return
    }

    const windowId =
      typeof options.windowId === 'number' ? options.windowId : chrome.windows.WINDOW_ID_CURRENT

    await chrome.sidePanel.open({ windowId })
    flowOk('SidePanel', '打开 Recall 主壳', startedAt, {
      via: typeof options.windowId === 'number' ? 'windowId' : 'WINDOW_ID_CURRENT',
      windowId
    })
  } catch (error) {
    flowFail('SidePanel', '打开 Recall 主壳', startedAt, error)
    throw error
  }
}

/**
 * 扩展页按钮手势内打开 Side Panel。
 * Getting Started 等不得 `sendMessage`→SW：bootstrap / 消息往返会丢掉 `sidePanel.open` 所需用户手势。
 */
export async function openRecallSidePanelFromExtensionPage(): Promise<void> {
  await openRecallSidePanel({ windowId: chrome.windows.WINDOW_ID_CURRENT })
}
