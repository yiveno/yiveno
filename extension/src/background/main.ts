import { openGettingStartedOnInstall } from '@/application/onboarding/open-getting-started-on-install'
import { ensureBackgroundBootstrapped } from '@/background/bootstrap'
import { handleBackgroundMessage } from '@/background/handlers/message-handler'
import { closeStaleTurnstileTabs } from '@/infrastructure/auth/turnstile-token-provider'
import { ensureSidePanelOpensOnActionClick } from '@/infrastructure/browser/side-panel'
import {
  attachChromeBookmarkSyncListenersAtStartup,
  syncChromeBookmarkSyncListenersWithSyncSetting
} from '@/background/listeners/chrome-bookmark-sync'
import {
  registerContextMenuItems,
  registerContextMenuListeners
} from '@/background/listeners/context-menu'
import { registerExternalAuthHandoffListener } from '@/background/listeners/external-auth-handoff'
import { registerUiBridgeListener } from '@/background/listeners/ui-bridge'
import { registerCommandListeners } from '@/background/listeners/commands'
import { closeOrphanOffscreenDocumentIfStale } from '@/infrastructure/browser/ensure-offscreen-document'
import { registerVoiceRecallNotificationClickListener } from '@/infrastructure/browser/voice-recall-notification'
import { registerChromeBookmarkRepairAlarmListener } from '@/background/listeners/chrome-bookmark-repair-alarm'
import { registerDreamingAlarmListener } from '@/background/listeners/dreaming-alarm'
import { registerBehaviorHistoryRefreshAlarmListener } from '@/background/listeners/behavior-history-refresh-alarm'
import { registerExcerptMediaFetchAlarmListener } from '@/background/listeners/excerpt-media-fetch-alarm'
import { registerMediaDownloadAlarmListener } from '@/background/listeners/media-download-alarm'
import { registerMediaUploadAlarmListener } from '@/background/listeners/media-upload-alarm'
import { registerLinkStatusSweepAlarmListener } from '@/background/listeners/link-status-sweep-alarm'
import { registerMemoryCloudSyncAlarmListener } from '@/background/listeners/memory-cloud-sync-alarm'
import { registerOmniboxListeners } from '@/background/listeners/omnibox'
import { registerSelectionToolbarKeepaliveListener } from '@/background/listeners/selection-toolbar-keepalive'
import { exposeClueGatewayDebug } from '@/infrastructure/debug/expose-clue-gateway-debug'
import { exposeMemoryDevDebug } from '@/infrastructure/debug/expose-memory-dev-debug'
import { exposeRecallTelemetryDebug } from '@/infrastructure/debug/expose-recall-telemetry-debug'
import { exposeDualThreadDebug } from '@/infrastructure/debug/expose-dual-thread-debug'
import { exposeRecallProbeSeedDebug } from '@/infrastructure/debug/probe/expose-recall-probe-seed-debug'
import { registerMetricProbeRuntime } from '@/infrastructure/debug/metric-probe/runtime'
import { logger } from '@/infrastructure/logging/logger'

/**
 * Background Service Worker 入口。
 *
 * 启动时 bootstrap 本地身份 / Memory DB / 书签导入与 sync；
 * 在此注册 runtime 消息与 onInstalled（含右键菜单）。
 * 禁止恢复旧书签管理器行为。
 */
if (import.meta.env.DEV) {
  // 扩展 SW 禁止动态 import()；DEV expose 须静态 import（prod 由 vite alias 指到 stub）。
  exposeClueGatewayDebug()
  exposeMemoryDevDebug()
  exposeRecallProbeSeedDebug()
  exposeRecallTelemetryDebug()
  exposeDualThreadDebug()
  registerMetricProbeRuntime()
  const id = chrome.runtime.id
  console.info(
    `[yiveno] DEV Probe Console → chrome-extension://${id}/probe-console.html（权威 UI；SW yiveno.* 为辅）`
  )
}
registerExternalAuthHandoffListener()
registerUiBridgeListener()
// 下列监听器须在 bootstrap/IDB 前同步挂上，避免 SW 冷启动丢事件（与 A2/A3/A6 同模式）
registerSelectionToolbarKeepaliveListener()
registerCommandListeners()
// 语音通知点击：SW 冷启动同步挂上，映射靠 notificationId 编码（保 sidePanel 手势）
registerVoiceRecallNotificationClickListener()
registerOmniboxListeners()
registerContextMenuListeners()
registerMemoryCloudSyncAlarmListener()
registerChromeBookmarkRepairAlarmListener()
registerDreamingAlarmListener()
registerLinkStatusSweepAlarmListener()
registerBehaviorHistoryRefreshAlarmListener()
registerExcerptMediaFetchAlarmListener()
registerMediaUploadAlarmListener()
registerMediaDownloadAlarmListener()

// SW 冷启动：尽早配置图标开 Side Panel，不等待 DB/bootstrap（chrome-extensions Rule 2）
void ensureSidePanelOpensOnActionClick().catch(error => {
  logger.error('SidePanel', 'SW 入口 setPanelBehavior 失败', error)
})
// 同步挂上监听，消除读 Settings 前的空窗；关持续同步时 sync 会再卸下
attachChromeBookmarkSyncListenersAtStartup()
void syncChromeBookmarkSyncListenersWithSyncSetting().catch(error => {
  logger.warn('Background', '启动时同步书签监听失败，将由 bootstrap 重试', error)
})

// AN4：SW 每次启动清扫残留 Turnstile 页（覆盖 SW 中途死亡 / 浏览器恢复；不用 onStartup）
void closeStaleTurnstileTabs().catch(error => {
  logger.warn('Background', '启动时清扫残留 Turnstile 页失败', error)
})
// P1-15③：SW 重启后清扫超时/无戳孤儿 offscreen，防无限驻留占麦
void closeOrphanOffscreenDocumentIfStale().catch(error => {
  logger.warn('Background', '启动时清扫孤儿 offscreen 失败', error)
})

chrome.runtime.onInstalled.addListener(details => {
  // install/update 后再次幂等配置，避免仅依赖 bootstrap 时序
  void ensureSidePanelOpensOnActionClick().catch(error => {
    logger.error('SidePanel', 'onInstalled setPanelBehavior 失败', error)
  })
  void ensureBackgroundBootstrapped()
    .then(async () => {
      await registerContextMenuItems()
      await openGettingStartedOnInstall(details.reason)
    })
    .catch(error => {
      logger.error('Background', '安装/更新后初始化失败', error)
    })
  logger.info('Background', 'v4 扩展已安装/更新', { reason: details.reason })
})

void ensureBackgroundBootstrapped().catch(error => {
  logger.error('Background', '启动初始化失败', error)
})

chrome.runtime.onMessage.addListener((message: unknown, sender, sendResponse) => {
  return handleBackgroundMessage(message, sendResponse, sender)
})
