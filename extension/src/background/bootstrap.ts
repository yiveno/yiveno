import { ensureMemoryItemsActiveIndexBackfill } from '@/application/memory/ensure-memory-items-active-index-backfill'
import { scheduleColdStartPipeline } from '@/application/onboarding/cold-start-pipeline-service'
import { maybeUploadDualThreadSketch } from '@/application/recall/dual-thread-learning-service'
import { refreshClueLlmCompleterFromDevConfig } from '@/application/recall/refresh-clue-llm-completer'
import { maybeAutoEnableSyncAfterRelogin } from '@/application/sync/maybe-auto-enable-sync-after-relogin'
import {
  bindBackgroundBootstrapRunner,
  ensureBackgroundBootstrapped,
  resetBackgroundBootstrapForTests
} from '@/background/bootstrap-ready'
import {
  handleGetSyncStatus,
  handleSetSyncEnabled
} from '@/background/handlers/account-sync-handler'
import { syncChromeBookmarkSyncListenersWithSyncSetting } from '@/background/listeners/chrome-bookmark-sync'
import { registerCommandListeners } from '@/background/listeners/commands'
import { registerContextMenuListeners } from '@/background/listeners/context-menu'
import { registerChromeBookmarkRepairAlarmListener } from '@/background/listeners/chrome-bookmark-repair-alarm'
import { registerDreamingAlarmListener } from '@/background/listeners/dreaming-alarm'
import { registerExcerptMediaFetchAlarmListener } from '@/background/listeners/excerpt-media-fetch-alarm'
import { registerMediaDownloadAlarmListener } from '@/background/listeners/media-download-alarm'
import { registerMediaUploadAlarmListener } from '@/background/listeners/media-upload-alarm'
import { registerLinkStatusSweepAlarmListener } from '@/background/listeners/link-status-sweep-alarm'
import { registerMemoryCloudSyncAlarmListener } from '@/background/listeners/memory-cloud-sync-alarm'
import { registerOmniboxListeners } from '@/background/listeners/omnibox'
import { registerSelectionToolbarKeepaliveListener } from '@/background/listeners/selection-toolbar-keepalive'
import { armBehaviorHistoryRefreshOnBootstrap } from '@/background/listeners/behavior-history-refresh-alarm'
import { clearLegacyAnonymousDeviceSessionIfNeeded } from '@/application/auth/clear-legacy-anonymous-device-session'
import { enqueueDeviceInvalidRemap } from '@/application/auth/device-invalid-remap'
import { setDeviceInvalidRemapPort } from '@/infrastructure/auth/device-invalid-remap-port'

// SW 入口加载本模块时即挂上端口，避免 context 401 早于 essential bootstrap
setDeviceInvalidRemapPort(enqueueDeviceInvalidRemap)
import { resumePendingVaultPurge } from '@/application/identity/resume-pending-vault-purge'
import { clearLegacyAuthSessionIfNeeded } from '@/infrastructure/auth/clear-legacy-auth-session'
import { ensureDeviceSessionReady } from '@/infrastructure/auth/ensure-device-session-ready'
import { ensureExtensionUninstallFeedbackUrl } from '@/infrastructure/auth/extension-uninstall-url'
import { ensureSidePanelOpensOnActionClick } from '@/infrastructure/browser/side-panel'
import {
  getCurrentOwnerId,
  getOrCreateLocalProfile
} from '@/infrastructure/identity/local-profile-service'
import {
  onSubscriptionChanged,
  type SubscriptionChangedEvent
} from '@/infrastructure/identity/subscription-service'
import { initializeMemoryDatabase } from '@/infrastructure/indexeddb/memory-db'
import { initUiLocaleFromSettings, loadUiLocaleCatalogIfNeeded } from '@/infrastructure/i18n/t'
import { getUserSettings } from '@/infrastructure/settings/user-settings-service'
import { logger } from '@/infrastructure/logging/logger'
import { flowFail, flowOk, flowStart } from '@/infrastructure/logging/flow-log'
import { installNlgGateMetricsChromeStorage } from '@/infrastructure/storage/nlg-gate-metrics-storage'
import { installLlmParseCacheSessionPersist } from '@/infrastructure/storage/llm-parse-cache-session-storage'
import { logChromeStorageQuotaSample } from '@/infrastructure/storage/chrome-storage-quota'
import type { UserSettings } from '@/core/settings/user-settings'

/**
 * 订阅变更时刷新线索 LLM completer（Background 层处理事件，符合分层架构）。
 * Pro 真实态落盘后：评估重登录自动开同步（空库 align_remote）。
 */
function handleSubscriptionChanged(event: SubscriptionChangedEvent): void {
  void refreshClueLlmCompleterFromDevConfig().catch(error => {
    logger.warn('Background', '订阅变更后线索 LLM 重挂失败', {
      reason: event.reason,
      error: error instanceof Error ? error.message : String(error)
    })
  })
  if (
    event.snapshot.isPro === true &&
    (event.reason === 'refreshed' || event.reason === 'forced')
  ) {
    void (async () => {
      try {
        // SW 禁止动态 import()：同步 handler 与评估函数均静态引入（契约测扫 bootstrap）
        await maybeAutoEnableSyncAfterRelogin({
          getLocalSyncableCount: async () => {
            const status = await handleGetSyncStatus({ includeRemote: false })
            if (!status.ok) {
              throw new Error(status.errorCode ?? 'SYNC_STATUS_FAILED')
            }
            return status.localCount
          },
          enqueueSetSyncEnabled: async enabled => {
            const response = await handleSetSyncEnabled(enabled)
            return {
              ok: response.ok,
              ...(response.ok ? {} : { errorCode: response.errorCode })
            }
          }
        })
      } catch (error) {
        logger.warn('Background', '重登录自动开同步评估失败', {
          reason: event.reason,
          error: error instanceof Error ? error.message : String(error)
        })
      }
    })()
  }
}

/**
 * 首条消息必需步：身份 / IDB / 监听器 / Side Panel。
 * 不 await 网络续期、locale 全量 parse、卸载 URL。
 */
async function bootstrapEssential(settings: UserSettings): Promise<{
  localProfileId: string
  ownerId: string
}> {
  // 只解析偏好，不阻塞 fetch+parse 文案目录（延后步补目录；此前 t() 回退 chrome.i18n）
  await initUiLocaleFromSettings({
    settings,
    loadCatalog: false
  }).catch(error => {
    logger.warn('Background', 'UI 语言偏好初始化失败，回退 chrome.i18n', error)
  })

  await ensureSidePanelOpensOnActionClick()

  const [profile, ownerId] = await Promise.all([getOrCreateLocalProfile(), getCurrentOwnerId()])
  await initializeMemoryDatabase()

  // 传入开关，避免再读 USER_SETTINGS
  await syncChromeBookmarkSyncListenersWithSyncSetting(settings.chromeBookmarkSyncEnabled)

  // 与 main.ts 入口重复注册；幂等，确保 bootstrap 路径也挂上（须同步注册）
  registerContextMenuListeners()
  registerOmniboxListeners()
  registerCommandListeners()
  registerSelectionToolbarKeepaliveListener()
  registerMemoryCloudSyncAlarmListener()
  registerChromeBookmarkRepairAlarmListener()
  registerDreamingAlarmListener()
  registerLinkStatusSweepAlarmListener()
  registerExcerptMediaFetchAlarmListener()
  registerMediaUploadAlarmListener()
  registerMediaDownloadAlarmListener()
  onSubscriptionChanged(handleSubscriptionChanged)

  return { localProfileId: profile.localProfileId, ownerId }
}

/**
 * 可延后步：不阻塞 ensureBackgroundBootstrapped 解锁首条消息。
 */
async function bootstrapDeferred(settings: UserSettings): Promise<void> {
  await ensureExtensionUninstallFeedbackUrl().catch(error => {
    logger.warn('Background', '登记卸载反馈 URL 失败', error)
  })

  // 文案目录：session 缓存命中则跳过 fetch+parse
  await loadUiLocaleCatalogIfNeeded().catch(error => {
    logger.warn('Background', '延后加载 UI 文案目录失败，继续用 chrome.i18n', error)
  })

  // 退登半毁补清：先于身份清理，避免脏桶残留
  await resumePendingVaultPurge().catch(error => {
    logger.warn('Background', '启动补清 pending_vault_purge 失败（fail-open）', error)
  })

  // C2：清残留匿名 / 401 作废 device；批 D：清 legacy auth_session；再 ensure device
  await clearLegacyAnonymousDeviceSessionIfNeeded().catch(error => {
    logger.warn('Background', '清残留匿名会话失败（fail-open）', error)
  })
  await clearLegacyAuthSessionIfNeeded().catch(error => {
    logger.warn('Background', '清 legacy auth_session 失败（fail-open）', error)
  })
  await ensureDeviceSessionReady().catch(error => {
    logger.warn('Background', 'ensure device session 失败（fail-open）', error)
  })

  // 透传必需步已读 settings，消重复读
  await refreshClueLlmCompleterFromDevConfig({ settings }).catch(error => {
    logger.warn('Background', '线索 LLM 开发配置加载失败，将仅用规则理解', error)
  })

  scheduleColdStartPipeline()
  void ensureMemoryItemsActiveIndexBackfill().catch(error => {
    logger.warn('Background', '活条目稀疏索引存量回填失败（静默，读路径已兜底）', error)
  })
  // P2-06：浏览习惯刷新挂载走延后步（与 listener 注册解耦）
  void armBehaviorHistoryRefreshOnBootstrap().catch(error => {
    logger.warn('Background', 'bootstrap 挂载浏览习惯刷新失败（静默）', error)
  })
  void maybeUploadDualThreadSketch().catch(error => {
    logger.warn('Background', '暗线汇总上传检查失败（静默）', error)
  })
  void installNlgGateMetricsChromeStorage().catch(error => {
    logger.warn('Background', 'NLG 门禁度量落盘接线失败（静默）', error)
  })
  void installLlmParseCacheSessionPersist().catch(error => {
    logger.warn('Background', 'LLM parse 缓存 session 接线失败（静默）', error)
  })
  void logChromeStorageQuotaSample('bootstrap')
}

/**
 * Background 启动：必需步完成后即解锁消息；延后步并行不阻塞。
 * 右键菜单项仅在 `chrome.runtime.onInstalled` 中注册，避免 reload 时重复调用 contextMenus API。
 */
async function bootstrapBackground(): Promise<void> {
  const startedAt = flowStart('Background', 'bootstrap 开始')
  try {
    // USER_SETTINGS 整次 bootstrap 只读一次
    const settings = await getUserSettings()
    const identity = await bootstrapEssential(settings)

    logger.info('Background', '本地身份与 Memory DB 已就绪（必需步完成，消息可处理）', {
      localProfileId: identity.localProfileId,
      ownerId: identity.ownerId,
      database: 'YivenoMemoryDB'
    })
    flowOk('Background', 'bootstrap 必需步完成', startedAt)

    void bootstrapDeferred(settings)
      .then(() => {
        flowOk('Background', 'bootstrap 延后步完成', startedAt)
      })
      .catch(error => {
        flowFail('Background', 'bootstrap 延后步失败（消息路径已可用）', startedAt, error)
      })
  } catch (error) {
    flowFail('Background', 'bootstrap 失败，下次消息将重试', startedAt, error)
    throw error
  }
}

bindBackgroundBootstrapRunner(bootstrapBackground)

export { ensureBackgroundBootstrapped, resetBackgroundBootstrapForTests }
