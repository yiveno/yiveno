import { handleVoiceRecallOpenCommand } from '@/application/recall/voice-recall-open'
import {
  dispatchExtensionCommand,
  registerExtensionCommandHandler
} from '@/background/commands/registry'
import { flashActionBadge } from '@/infrastructure/browser/action-badge'
import { ensureVoiceCommandCacheWarm } from '@/infrastructure/browser/voice-command-cache'
import {
  focusOrOpenLibraryTab,
  focusOrOpenSettingsTab
} from '@/infrastructure/browser/extension-tab'
import { startRegionCaptureForTab } from '@/infrastructure/browser/region-capture-command'
import { dispatchSelectionToolbarCommand } from '@/infrastructure/browser/selection-toolbar-command'
import { logger } from '@/infrastructure/logging/logger'

let listenersRegistered = false

/** 打开库/设置失败时闪 action badge，与划词 no_receiver 一致。 */
async function runOpenExtensionPageCommand(
  openPage: () => Promise<boolean>,
  commandId: 'open_library' | 'open_settings'
): Promise<void> {
  const ok = await openPage()
  if (ok) {
    return
  }
  logger.warn('Commands', '打开扩展页失败', { commandId })
  await flashActionBadge('error')
}

/**
 * 注册自定义命令处理器与 chrome.commands.onCommand 监听。
 * `_execute_action` / 工具栏点击由 `ensureSidePanelOpensOnActionClick` 打开 Side Panel，不进入本 `onCommand` 路径。
 * 书签写入靠 Chrome 原生书签 + sync 监听，不提供「保存当前页」快捷键。
 */
export function registerCommandListeners(): void {
  if (listenersRegistered) {
    return
  }
  listenersRegistered = true

  registerExtensionCommandHandler('open_library', async () => {
    await runOpenExtensionPageCommand(focusOrOpenLibraryTab, 'open_library')
  })

  registerExtensionCommandHandler('open_settings', async () => {
    await runOpenExtensionPageCommand(focusOrOpenSettingsTab, 'open_settings')
  })

  registerExtensionCommandHandler('save_selection', async () => {
    const result = await dispatchSelectionToolbarCommand('SELECTION_SAVE')
    // ignored：无选区 / 无活动标签静默；不可存页闪 !；no_receiver：无法到达划词脚本
    if (result.status === 'no_receiver') {
      await flashActionBadge('error')
    } else if (result.status === 'ignored' && result.reason === 'unsavable_page') {
      await flashActionBadge('error')
    }
  })

  registerExtensionCommandHandler('save_selection_with_note', async () => {
    const result = await dispatchSelectionToolbarCommand('SELECTION_OPEN_NOTE')
    if (result.status === 'no_receiver') {
      await flashActionBadge('error')
    } else if (result.status === 'ignored' && result.reason === 'unsavable_page') {
      await flashActionBadge('error')
    }
  })

  // 须在同步前缀前完成 handler 注册；预载缓存异步、不挡注册
  registerExtensionCommandHandler('voice_recall_open', async () => {
    await handleVoiceRecallOpenCommand()
  })

  registerExtensionCommandHandler('region_capture', async () => {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true })
    if (!tab) {
      await flashActionBadge('error')
      return
    }
    await startRegionCaptureForTab(tab)
  })

  chrome.commands.onCommand.addListener(command => {
    void dispatchExtensionCommand(command).catch(error => {
      logger.error('Commands', '命令分发失败', error)
    })
  })

  ensureVoiceCommandCacheWarm()

  logger.info('Commands', '快捷键命令监听器已注册')
}

/** 测试用：重置监听器注册状态。 */
export function resetCommandListenersForTests(): void {
  listenersRegistered = false
}
