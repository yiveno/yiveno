/**
 * 语音快捷键反馈通知（打开成功 / 没听清 / 候选已备好 / 麦授权引导）。
 * 发送失败只记日志，不抛、不回滚打开。
 *
 * 两类点击行为互不混淆：
 * - 带 tabId：聚焦已打开标签
 * - 带 openSidePanelOnClick：在点击同步块内调 sidePanel.open（赶手势）
 *
 * SW 冷启动：须在入口同步注册 onClicked。点击意图编码进 notificationId
 *（panel / tab:{id}），避免 session await 丢掉 sidePanel.open 手势；
 * 同时把映射写入 chrome.storage.session 作观测与 tab 聚焦补强。
 */

import { openRecallSidePanel } from '@/infrastructure/browser/side-panel'
import { getUserSettings } from '@/infrastructure/settings/user-settings-service'
import { logger } from '@/infrastructure/logging/logger'

/** 通知 id 前缀。 */
const NOTIFICATION_ID_PREFIX = 'yiveno-voice-recall-'

/** session 中通知点击映射键（补强 / 观测；开面板不依赖 await 读此键）。 */
export const VOICE_RECALL_NOTIFICATION_CLICK_MAP_KEY = 'yiveno.voiceRecallNotificationClickMap'

type NotificationClickAction = { kind: 'tab'; tabId: number } | { kind: 'open_side_panel' }

type NotificationClickMap = Record<string, NotificationClickAction>

let clickListenerRegistered = false

/** 从 notificationId 同步解析点击动作（保 sidePanel.open 手势）。 */
export function parseVoiceRecallNotificationClickAction(
  notificationId: string
): NotificationClickAction | null {
  if (!notificationId.startsWith(NOTIFICATION_ID_PREFIX)) {
    return null
  }
  const rest = notificationId.slice(NOTIFICATION_ID_PREFIX.length)
  if (rest.startsWith('panel-')) {
    return { kind: 'open_side_panel' }
  }
  const tabMatch = /^tab-(\d+)-/.exec(rest)
  if (tabMatch) {
    const tabId = Number(tabMatch[1])
    if (Number.isFinite(tabId)) {
      return { kind: 'tab', tabId }
    }
  }
  return null
}

function buildNotificationId(action: NotificationClickAction | null): string {
  const stamp = Date.now()
  if (!action) {
    return `${NOTIFICATION_ID_PREFIX}info-${stamp}`
  }
  if (action.kind === 'open_side_panel') {
    return `${NOTIFICATION_ID_PREFIX}panel-${stamp}`
  }
  return `${NOTIFICATION_ID_PREFIX}tab-${action.tabId}-${stamp}`
}

async function persistClickAction(
  notificationId: string,
  action: NotificationClickAction
): Promise<void> {
  try {
    const bag = await chrome.storage.session.get(VOICE_RECALL_NOTIFICATION_CLICK_MAP_KEY)
    const raw = bag[VOICE_RECALL_NOTIFICATION_CLICK_MAP_KEY]
    const map: NotificationClickMap =
      raw && typeof raw === 'object' && !Array.isArray(raw)
        ? { ...(raw as NotificationClickMap) }
        : {}
    map[notificationId] = action
    await chrome.storage.session.set({ [VOICE_RECALL_NOTIFICATION_CLICK_MAP_KEY]: map })
  } catch (error) {
    logger.warn('VoiceRecall', '通知点击映射写入 session 失败（id 编码仍可用）', {
      error: error instanceof Error ? error.message : String(error)
    })
  }
}

async function clearPersistedClickAction(notificationId: string): Promise<void> {
  try {
    const bag = await chrome.storage.session.get(VOICE_RECALL_NOTIFICATION_CLICK_MAP_KEY)
    const raw = bag[VOICE_RECALL_NOTIFICATION_CLICK_MAP_KEY]
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      return
    }
    const map = { ...(raw as NotificationClickMap) }
    if (!(notificationId in map)) {
      return
    }
    delete map[notificationId]
    await chrome.storage.session.set({ [VOICE_RECALL_NOTIFICATION_CLICK_MAP_KEY]: map })
  } catch {
    // 忽略
  }
}

/** 处理通知点击：开面板必须同步发起；tab 聚焦可异步。 */
function handleNotificationClicked(notificationId: string): void {
  void chrome.notifications.clear(notificationId).catch(() => {})
  const action = parseVoiceRecallNotificationClickAction(notificationId)
  void clearPersistedClickAction(notificationId)

  if (!action) {
    logger.info('VoiceRecall', '通知点击无动作编码', { notificationId })
    return
  }

  if (action.kind === 'open_side_panel') {
    // 点击是新鲜手势：同步发起 open（禁止先 await storage）
    void openRecallSidePanel().catch(error => {
      logger.warn('VoiceRecall', '通知点击开面板失败', {
        error: error instanceof Error ? error.message : String(error)
      })
    })
    return
  }

  const tabId = action.tabId
  void chrome.tabs
    .get(tabId)
    .then(async tab => {
      if (typeof tab.id === 'number') {
        await chrome.tabs.update(tab.id, { active: true })
      }
      if (typeof tab.windowId === 'number') {
        await chrome.windows.update(tab.windowId, { focused: true })
      }
    })
    .catch(error => {
      logger.warn('VoiceRecall', '通知点击聚焦标签失败', {
        tabId,
        error: error instanceof Error ? error.message : String(error)
      })
    })
}

/**
 * SW 启动同步注册 notifications.onClicked（须在 bootstrap 前挂上，防冷启动丢点击）。
 * 可重复调用；只注册一次。
 */
export function registerVoiceRecallNotificationClickListener(): void {
  if (clickListenerRegistered) {
    return
  }
  if (typeof chrome === 'undefined' || !chrome.notifications?.onClicked) {
    return
  }
  clickListenerRegistered = true
  chrome.notifications.onClicked.addListener(notificationId => {
    handleNotificationClicked(notificationId)
  })
  logger.info('VoiceRecall', 'notifications.onClicked 已同步注册')
}

/** 仅测试：重置点击监听注册状态与 session 映射。 */
export async function resetVoiceRecallNotificationListenersForTests(): Promise<void> {
  clickListenerRegistered = false
  try {
    await chrome.storage.session.remove(VOICE_RECALL_NOTIFICATION_CLICK_MAP_KEY)
  } catch {
    // 测试环境可能无 session
  }
}

/** 发一条通知；失败吞掉并打日志。静音开关关时真停（不创建通知）。 */
export async function showVoiceRecallNotification(input: {
  title: string
  message: string
  /** 点击通知时聚焦的标签；缺省则仅关闭通知 */
  tabId?: number
  /**
   * 点击时在同步块内开 Side Panel（handoff 类通知）。
   * 与 tabId 互斥；同时传入时优先开面板。
   */
  openSidePanelOnClick?: boolean
  /**
   * P2-06：麦授权引导等非「结果」通知；为真时无视 voiceResultNotificationEnabled 静音。
   */
  bypassResultMute?: boolean
}): Promise<boolean> {
  if (!input.bypassResultMute) {
    try {
      const settings = await getUserSettings()
      if (!settings.voiceResultNotificationEnabled) {
        logger.info('VoiceRecall', '语音系统通知已静音，跳过', {
          path: 'notification_muted',
          titlePreview: input.title.slice(0, 40)
        })
        return false
      }
    } catch (error) {
      logger.warn('VoiceRecall', '读语音通知静音设置失败，仍尝试发通知', {
        error: error instanceof Error ? error.message : String(error)
      })
    }
  }

  registerVoiceRecallNotificationClickListener()
  const action: NotificationClickAction | null = input.openSidePanelOnClick
    ? { kind: 'open_side_panel' }
    : typeof input.tabId === 'number'
      ? { kind: 'tab', tabId: input.tabId }
      : null
  const notificationId = buildNotificationId(action)
  try {
    if (action) {
      void persistClickAction(notificationId, action)
    }
    await chrome.notifications.create(notificationId, {
      type: 'basic',
      iconUrl: chrome.runtime.getURL('images/icon128.png'),
      title: input.title,
      message: input.message,
      priority: 1
    })
    logger.info('VoiceRecall', '已发通知', {
      notificationId,
      titlePreview: input.title.slice(0, 40),
      hasTab: typeof input.tabId === 'number',
      openSidePanelOnClick: Boolean(input.openSidePanelOnClick)
    })
    return true
  } catch (error) {
    void clearPersistedClickAction(notificationId)
    logger.warn('VoiceRecall', '通知发送失败（不影响打开）', {
      error: error instanceof Error ? error.message : String(error)
    })
    return false
  }
}
