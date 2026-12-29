import { CodedError } from '@/core/common/coded-error'
import { optionalProp } from '@/core/common/optional-props'
import { USER_SETTINGS_STORAGE_KEY } from '@/core/settings/user-settings'
import { captureTextExcerptFromContextMenu } from '@/application/capture/capture-text-excerpt-service'
import { capturePagePreviewOnSave } from '@/application/memory/page-preview-capture-service'
import { ensureBackgroundBootstrapped } from '@/background/bootstrap-ready'
import { resolveMemoryErrorCode } from '@/background/handlers/memory-handler'
import { flashActionBadge } from '@/infrastructure/browser/action-badge'
import { isSavablePageUrl } from '@/infrastructure/browser/active-tab-reader'
import { startRegionCaptureForTab } from '@/infrastructure/browser/region-capture-command'
import { notifySelectionToolbarError } from '@/infrastructure/browser/selection-toolbar-command'
import { notifyExcerptCaptureSucceeded } from '@/infrastructure/messaging/notify-excerpt-capture-succeeded'
import { initUiLocaleFromSettings, loadUiLocaleCatalogIfNeeded, t } from '@/infrastructure/i18n/t'
import { logger } from '@/infrastructure/logging/logger'
import { bumpExcerptCaptureCount } from '@/infrastructure/storage/first-recall-onboarding-storage'
import { bumpMemoryVaultRevision } from '@/infrastructure/storage/memory-vault-revision-storage'

/** 右键菜单：保存选区到 Yiveno。 */
export const CONTEXT_MENU_SAVE_SELECTION_ID = 'yiveno-save-selection' as const

/** 右键菜单：框选保存到 Yiveno。 */
export const CONTEXT_MENU_REGION_CAPTURE_ID = 'yiveno-region-capture' as const

function getSaveSelectionTitle(): string {
  return t('context_menu_save_selection')
}

function getRegionCaptureTitle(): string {
  return t('context_menu_region_capture')
}

let listenersRegistered = false
let registerMenuInFlight: Promise<void> | null = null

type ContextMenuContexts = NonNullable<chrome.contextMenus.CreateProperties['contexts']>

/**
 * `contextMenus.create` 同步返回菜单 ID，不返回 Promise；
 * 仍须回调消费 `lastError`（切勿 `await create`）。
 */
function createContextMenuItem(input: {
  id: string
  title: string
  contexts: ContextMenuContexts
}): Promise<void> {
  return new Promise((resolve, reject) => {
    chrome.contextMenus.create(
      {
        id: input.id,
        title: input.title,
        contexts: input.contexts
      },
      () => {
        const { lastError } = chrome.runtime
        if (lastError) {
          reject(new Error(lastError.message))
          return
        }
        resolve()
      }
    )
  })
}

/** 创建或更新单个菜单项（先 update 原生 Promise，不存在再 create 回调）。 */
async function upsertContextMenuItem(input: {
  id: string
  title: string
  contexts: ContextMenuContexts
}): Promise<void> {
  try {
    await chrome.contextMenus.update(input.id, { title: input.title, contexts: input.contexts })
    return
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    if (!message.includes('No matching item') && !message.includes('Cannot find menu item')) {
      throw error
    }
  }

  await createContextMenuItem(input)
}

/** 创建或更新右键菜单项；并发调用会合并为一次。仅在 chrome.runtime.onInstalled 中调用。 */
export async function registerContextMenuItems(): Promise<void> {
  if (registerMenuInFlight) {
    return registerMenuInFlight
  }

  registerMenuInFlight = (async () => {
    // 强制语言下须先装载目录，避免冷启 onInstalled 用浏览器语言
    await loadUiLocaleCatalogIfNeeded()
    await upsertContextMenuItem({
      id: CONTEXT_MENU_SAVE_SELECTION_ID,
      title: getSaveSelectionTitle(),
      contexts: ['selection']
    })
    await upsertContextMenuItem({
      id: CONTEXT_MENU_REGION_CAPTURE_ID,
      title: getRegionCaptureTitle(),
      contexts: ['page', 'image', 'link']
    })
  })()
    .catch(error => {
      logger.error('ContextMenu', '注册右键菜单失败', error)
      throw error
    })
    .finally(() => {
      registerMenuInFlight = null
    })

  return registerMenuInFlight
}

/** 处理右键菜单点击：保存 Text Excerpt 或启动框选。 */
export async function handleContextMenuClick(
  info: chrome.contextMenus.OnClickData,
  tab?: chrome.tabs.Tab
): Promise<void> {
  if (info.menuItemId === CONTEXT_MENU_REGION_CAPTURE_ID) {
    if (!tab) {
      await flashActionBadge('error')
      return
    }
    await startRegionCaptureForTab(tab)
    return
  }

  if (info.menuItemId !== CONTEXT_MENU_SAVE_SELECTION_ID) {
    return
  }

  const selectionText = info.selectionText?.trim()
  const sourceUrl = info.pageUrl ?? tab?.url
  if (!selectionText || !sourceUrl) {
    throw new CodedError('CAPTURE_EMPTY_SELECTION')
  }

  if (!isSavablePageUrl(sourceUrl)) {
    throw new CodedError('CAPTURE_UNSAVABLE_PAGE')
  }

  const { item, duplicate } = await captureTextExcerptFromContextMenu({
    selectionText,
    sourceUrl,
    pageTitle: tab?.title ?? '',
    ...optionalProp('tabId', tab?.id)
  })

  if (!duplicate) {
    void flashActionBadge('success')
    notifyExcerptCaptureSucceeded()
    // 与划词 CAPTURE_TEXT_EXCERPT 同口径：计数 + 库修订 + 页预览 + 会话角标
    void bumpExcerptCaptureCount().catch(error => {
      logger.warn('Capture', '右键摘录计数更新失败', error)
    })
    void bumpMemoryVaultRevision().catch(error => {
      logger.warn('Capture', '右键库修订信号更新失败', error)
    })
    // 右键不经 CAPTURE_TEXT_EXCERPT handler：此处补保存时截图，并透传 windowId
    void capturePagePreviewOnSave({
      pageUrl: sourceUrl,
      ...optionalProp('windowId', tab?.windowId)
    }).catch(error => {
      logger.warn('PagePreview', '右键保存后截图失败', error)
    })
  }
  logger.info('ContextMenu', '选区已保存为 Text Excerpt', {
    memoryItemId: item.id,
    sourceUrl,
    duplicate
  })
}

/** 注册右键菜单与点击监听器（仅 Background 调用一次）。 */
export function registerContextMenuListeners(): void {
  if (listenersRegistered) {
    return
  }
  listenersRegistered = true

  chrome.contextMenus.onClicked.addListener((info, tab) => {
    void ensureBackgroundBootstrapped()
      .then(() => handleContextMenuClick(info, tab))
      .catch(async error => {
        logger.error('ContextMenu', '保存选区失败', error)
        const code = resolveMemoryErrorCode(error, 'MEMORY_OPERATION_FAILED')
        const tabId = tab?.id
        let shown = false
        if (tabId !== undefined) {
          shown = await notifySelectionToolbarError(tabId, code)
        }
        if (!shown) {
          // P2-05：受限页（含右键图）无 content script — 系统通知明示
          if (code === 'CAPTURE_UNSAVABLE_PAGE' && chrome.notifications?.create) {
            try {
              await chrome.notifications.create(`yiveno-capture-unsavable-${Date.now()}`, {
                type: 'basic',
                iconUrl: 'images/icon128.png',
                title: t('app_name'),
                message: t('error_capture_unsavable_page')
              })
            } catch (notifyError) {
              logger.warn('ContextMenu', '受限页不可存通知失败', {
                error: notifyError instanceof Error ? notifyError.message : String(notifyError)
              })
            }
          }
          void flashActionBadge('error')
        }
      })
  })

  // 语言偏好变更后重载文案目录并刷新菜单标题
  chrome.storage.onChanged.addListener((changes, areaName) => {
    if (areaName !== 'local' || !(USER_SETTINGS_STORAGE_KEY in changes)) {
      return
    }
    void initUiLocaleFromSettings()
      .then(() => registerContextMenuItems())
      .catch(error => {
        logger.warn('ContextMenu', '语言变更后刷新菜单失败', error)
      })
  })

  logger.info('ContextMenu', '右键选区菜单监听器已注册')
}

/** 测试用：重置监听器注册状态。 */
export function resetContextMenuListenersForTests(): void {
  listenersRegistered = false
  registerMenuInFlight = null
}
