import type {
  GetAiHostedQuotaResponse,
  GetUserSettingsResponse,
  UpdateUserSettingsResponse
} from '@/core/messaging/settings-messages'
import { UserSettingsPatchSchema, type UserSettings } from '@/core/settings/user-settings'
import { invalidateChromeBookmarkRepairCompletion } from '@/application/capture/chrome-bookmark-sync-service'
import { ensureChromeBookmarksImported } from '@/application/capture/import-chrome-bookmarks-service'
import { resumeAsyncMemoryEmbeddingAfterAuth } from '@/application/memory/schedule-async-memory-embedding'
import { resumeAsyncMemoryLlmEnrichmentAfterQuota } from '@/application/memory/schedule-async-memory-llm-enrichment'
import { refreshClueLlmCompleterFromDevConfig } from '@/application/recall/refresh-clue-llm-completer'
import { syncChromeBookmarkSyncListenersWithSyncSetting } from '@/background/listeners/chrome-bookmark-sync'
import { cancelBehaviorHistoryImport } from '@/application/behavior/import-behavior-history-service'
import { ensureBehaviorHistoryRefreshAlarm } from '@/infrastructure/sync/behavior-history-refresh-alarm'
import { ensureLinkStatusSweepAlarm } from '@/infrastructure/sync/link-status-sweep-alarm'
import { fetchHostedQuota } from '@/infrastructure/ai/hosted-quota-api-client'
import { readBrowserOnline } from '@/infrastructure/browser/browser-online'
import { getWorkerApiAccessToken } from '@/infrastructure/identity/worker-api-access-token'
import {
  getUserSettings,
  updateUserSettings
} from '@/infrastructure/settings/user-settings-service'
import {
  clearBookmarkImportDecision,
  writeBookmarkImportSkipped
} from '@/infrastructure/storage/bookmark-import-decision-storage'
import { flowFail, flowOk, flowStart } from '@/infrastructure/logging/flow-log'
import { logger } from '@/infrastructure/logging/logger'

function toErrorPayload(error: unknown): string | undefined {
  return error instanceof Error ? error.message : undefined
}

/** 读取用户设置。 */
export async function handleGetUserSettings(): Promise<GetUserSettingsResponse> {
  const startedAt = flowStart('Settings', '读取用户设置')
  try {
    const settings = await getUserSettings()
    flowOk('Settings', '读取用户设置', startedAt, {
      selectionToolbarEnabled: settings.selectionToolbarEnabled,
      aiFeaturesEnabled: settings.aiFeaturesEnabled,
      chromeBookmarkIngestEnabled: settings.chromeBookmarkIngestEnabled,
      chromeBookmarkSyncEnabled: settings.chromeBookmarkSyncEnabled
    })
    return { ok: true, settings }
  } catch (error) {
    flowFail('Settings', '读取用户设置', startedAt, error)
    const debug = toErrorPayload(error)
    return {
      ok: false,
      errorCode: 'SETTINGS_READ_FAILED',
      ...(debug ? { error: debug } : {})
    }
  }
}

/** 更新用户设置。 */
export async function handleUpdateUserSettings(
  payload: unknown
): Promise<UpdateUserSettingsResponse> {
  const startedAt = flowStart('Settings', '更新用户设置')
  try {
    const parsed = UserSettingsPatchSchema.parse(payload)
    const patch: Partial<UserSettings> = {}
    if (typeof parsed.selectionToolbarEnabled === 'boolean') {
      patch.selectionToolbarEnabled = parsed.selectionToolbarEnabled
    }
    if (typeof parsed.aiFeaturesEnabled === 'boolean') {
      patch.aiFeaturesEnabled = parsed.aiFeaturesEnabled
    }
    if (typeof parsed.linkStatusSweepEnabled === 'boolean') {
      patch.linkStatusSweepEnabled = parsed.linkStatusSweepEnabled
    }
    if (typeof parsed.chromeBookmarkIngestEnabled === 'boolean') {
      patch.chromeBookmarkIngestEnabled = parsed.chromeBookmarkIngestEnabled
    }
    if (typeof parsed.chromeBookmarkSyncEnabled === 'boolean') {
      patch.chromeBookmarkSyncEnabled = parsed.chromeBookmarkSyncEnabled
      // ADR-031：sync 权威——开则 ingest 开；关则 ingest 关（数据不动）
      patch.chromeBookmarkIngestEnabled = parsed.chromeBookmarkSyncEnabled === true
    }
    if (typeof parsed.mcpReadOnlyEnabled === 'boolean') {
      patch.mcpReadOnlyEnabled = parsed.mcpReadOnlyEnabled
    }
    if (typeof parsed.recallOutcomePairSoftAdjustEnabled === 'boolean') {
      patch.recallOutcomePairSoftAdjustEnabled = parsed.recallOutcomePairSoftAdjustEnabled
    }
    if (typeof parsed.dualThreadLocalLearningEnabled === 'boolean') {
      patch.dualThreadLocalLearningEnabled = parsed.dualThreadLocalLearningEnabled
    }
    if (typeof parsed.dualThreadContributeAggregatesEnabled === 'boolean') {
      patch.dualThreadContributeAggregatesEnabled = parsed.dualThreadContributeAggregatesEnabled
    }
    if (typeof parsed.behaviorHistoryEnabled === 'boolean') {
      if (parsed.behaviorHistoryEnabled) {
        // 置 true：须已有 history 权限；未授予则保持 false 且不挂闹钟
        const granted = await chrome.permissions.contains({ permissions: ['history'] })
        patch.behaviorHistoryEnabled = granted
      } else {
        patch.behaviorHistoryEnabled = false
      }
    }
    if (parsed.uiLocalePreference !== undefined) {
      patch.uiLocalePreference = parsed.uiLocalePreference
    }
    if (parsed.colorModePreference !== undefined) {
      patch.colorModePreference = parsed.colorModePreference
    }
    if (parsed.accentPreference !== undefined) {
      patch.accentPreference = parsed.accentPreference
    }
    if (typeof parsed.contentExtractEnabled === 'boolean') {
      patch.contentExtractEnabled = parsed.contentExtractEnabled
    }
    if (typeof parsed.voiceRecallOpenEnabled === 'boolean') {
      patch.voiceRecallOpenEnabled = parsed.voiceRecallOpenEnabled
    }
    if (typeof parsed.captureEchoEnabled === 'boolean') {
      patch.captureEchoEnabled = parsed.captureEchoEnabled
    }
    if (typeof parsed.voiceResultNotificationEnabled === 'boolean') {
      patch.voiceResultNotificationEnabled = parsed.voiceResultNotificationEnabled
    }
    const settings = await updateUserSettings(patch)
    if (typeof patch.aiFeaturesEnabled === 'boolean') {
      // AI 开关变更后立刻重挂 / 清空线索 LLM completer
      await refreshClueLlmCompleterFromDevConfig()
      if (patch.aiFeaturesEnabled) {
        // 重新打开 AI：解除 enrichment 配额熔断与 embed auth 熔断；
        // embed 配额熔断仅身份变化时清（开 AI ≠ 换身份）
        resumeAsyncMemoryLlmEnrichmentAfterQuota()
        const accessToken = await getWorkerApiAccessToken()
        await resumeAsyncMemoryEmbeddingAfterAuth(accessToken)
      }
    }
    if (typeof patch.linkStatusSweepEnabled === 'boolean') {
      // 巡检开关：挂/卸独立闹钟（不联动 AI）
      await ensureLinkStatusSweepAlarm(patch.linkStatusSweepEnabled)
    }
    if (typeof patch.behaviorHistoryEnabled === 'boolean') {
      if (patch.behaviorHistoryEnabled) {
        await ensureBehaviorHistoryRefreshAlarm(true)
      } else {
        await ensureBehaviorHistoryRefreshAlarm(false)
        await cancelBehaviorHistoryImport()
      }
    }
    // 一次性导入授权：只跑 bulk，不挂持续监听（同批开 sync 时由下方 sync 分支 ensure）
    if (typeof patch.chromeBookmarkIngestEnabled === 'boolean') {
      if (patch.chromeBookmarkIngestEnabled) {
        // 同意导入：清跳过标记（与首存决策卡 / GS skip 对齐）
        void clearBookmarkImportDecision().catch(error => {
          logger.warn('Settings', '清除书签导入跳过标记失败', error)
        })
        if (patch.chromeBookmarkSyncEnabled !== true) {
          void ensureChromeBookmarksImported().catch(error => {
            logger.warn('Settings', '开启书签导入授权后导入失败', error)
          })
        }
      } else {
        // 关 ingest：记为跳过，避免 Side Panel 再弹未选决策卡
        void writeBookmarkImportSkipped().catch(error => {
          logger.warn('Settings', '写入书签导入跳过标记失败', error)
        })
        logger.info('Settings', '已关闭书签导入授权（不删已导入条目）')
      }
    }
    // 单一同步：挂/卸监听；开 → ensure；关 → 停 ensure（不调用）+ 卸监听 + 停对账门禁
    if (typeof patch.chromeBookmarkSyncEnabled === 'boolean') {
      await invalidateChromeBookmarkRepairCompletion()
      await syncChromeBookmarkSyncListenersWithSyncSetting(patch.chromeBookmarkSyncEnabled)
      if (patch.chromeBookmarkSyncEnabled) {
        // ingest 同批已置 true：跳过标记清理由上方 ingest 分支负责
        void ensureChromeBookmarksImported().catch(error => {
          logger.warn('Settings', '开启书签同步后全量/对齐失败', error)
        })
      } else {
        // ingest 同批已置 false：跳过标记由上方 ingest 分支写入
        logger.info('Settings', '已关闭书签同步：ingest 已关、增量监听已卸载、ensure 不触发')
      }
    }
    flowOk('Settings', '更新用户设置', startedAt, {
      patchKeys: Object.keys(patch),
      selectionToolbarEnabled: settings.selectionToolbarEnabled,
      aiFeaturesEnabled: settings.aiFeaturesEnabled,
      chromeBookmarkIngestEnabled: settings.chromeBookmarkIngestEnabled,
      chromeBookmarkSyncEnabled: settings.chromeBookmarkSyncEnabled,
      mcpReadOnlyEnabled: settings.mcpReadOnlyEnabled,
      behaviorHistoryEnabled: settings.behaviorHistoryEnabled
    })
    return { ok: true, settings }
  } catch (error) {
    flowFail('Settings', '更新用户设置', startedAt, error)
    const debug = toErrorPayload(error)
    return {
      ok: false,
      errorCode: 'SETTINGS_UPDATE_FAILED',
      ...(debug ? { error: debug } : {})
    }
  }
}

/** 读取托管 Clue LLM 月/日配额（须登录）。 */
export async function handleGetAiHostedQuota(): Promise<GetAiHostedQuotaResponse> {
  const startedAt = flowStart('Settings', '读取托管配额')
  try {
    const accessToken = await getWorkerApiAccessToken()
    if (!accessToken) {
      flowOk('Settings', '读取托管配额', startedAt, { reason: 'not_signed_in' })
      return { ok: false, errorCode: 'AI_HOSTED_QUOTA_AUTH_REQUIRED' }
    }
    const quota = await fetchHostedQuota(accessToken)
    flowOk('Settings', '读取托管配额', startedAt, {
      tier: quota.tier,
      used: quota.used,
      limit: quota.limit
    })
    return { ok: true, quota }
  } catch (error) {
    // client 已记录分类失败（含 url / failureKind），此处不重复记行
    const debug = toErrorPayload(error)
    const errorCode = readBrowserOnline() ? 'AI_HOSTED_QUOTA_FAILED' : 'AI_HOSTED_QUOTA_OFFLINE'
    return {
      ok: false,
      errorCode,
      ...(debug ? { error: debug } : {})
    }
  }
}
