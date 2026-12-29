import type {
  GetAiHostedQuotaResponse,
  GetUserSettingsResponse,
  UpdateUserSettingsResponse
} from '@/core/messaging/settings-messages'
import { UserSettingsPatchSchema, type UserSettings } from '@/core/settings/user-settings'
import { resolveSelectionToolbarActionsForWrite } from '@/core/settings/selection-toolbar-actions'
import { invalidateChromeBookmarkRepairCompletion } from '@/application/capture/chrome-bookmark-sync-service'
import { ensureChromeBookmarksImported } from '@/application/capture/import-chrome-bookmarks-service'
import { resumeAsyncMemoryEmbeddingAfterAuth } from '@/application/memory/schedule-async-memory-embedding'
import { resumeAsyncMemoryLlmEnrichmentAfterQuota } from '@/application/memory/schedule-async-memory-llm-enrichment'
import { refreshClueLlmCompleterFromDevConfig } from '@/application/recall/refresh-clue-llm-completer'
import { syncChromeBookmarkSyncListenersWithSyncSetting } from '@/background/listeners/chrome-bookmark-sync'
import { cancelBehaviorHistoryImport } from '@/application/behavior/import-behavior-history-service'
import { ensureBehaviorHistoryRefreshAlarm } from '@/infrastructure/sync/behavior-history-refresh-alarm'
import { ensureLinkStatusSweepAlarm } from '@/infrastructure/sync/link-status-sweep-alarm'
import {
  resolveHostedQuota,
  toHostedQuotaClientSnapshot
} from '@/infrastructure/data-service/hosted-quota-service'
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
    // 划选：以动作表为准；旧 enabled patch 映射为全取消/保持；enabled 字段随动作派生
    if (parsed.selectionToolbarActions !== undefined) {
      const resolved = resolveSelectionToolbarActionsForWrite(parsed.selectionToolbarActions)
      patch.selectionToolbarActions = resolved.actions
      patch.selectionToolbarEnabled = resolved.actions.some(action => action.visible)
    } else if (typeof parsed.selectionToolbarEnabled === 'boolean') {
      const current = await getUserSettings()
      if (parsed.selectionToolbarEnabled === false) {
        const hidden = current.selectionToolbarActions.map(action => ({
          ...action,
          visible: false
        }))
        patch.selectionToolbarActions = hidden
        patch.selectionToolbarEnabled = false
      } else {
        // 旧客户端开总开关：若当前全关则回落默认全可见；否则只同步派生位
        const anyVisible = current.selectionToolbarActions.some(action => action.visible)
        if (!anyVisible) {
          const restored = resolveSelectionToolbarActionsForWrite(
            current.selectionToolbarActions.map(action => ({ ...action, visible: true }))
          )
          patch.selectionToolbarActions = restored.actions
          patch.selectionToolbarEnabled = true
        } else {
          patch.selectionToolbarEnabled = true
        }
      }
    }
    if (typeof parsed.selectionAutoTitleEnabled === 'boolean') {
      patch.selectionAutoTitleEnabled = parsed.selectionAutoTitleEnabled
    }
    if (typeof parsed.aiFeaturesEnabled === 'boolean') {
      patch.aiFeaturesEnabled = parsed.aiFeaturesEnabled
    }
    if (typeof parsed.linkStatusSweepEnabled === 'boolean') {
      patch.linkStatusSweepEnabled = parsed.linkStatusSweepEnabled
    }
    // 批 4：忽略客户端单独传 ingest（内部派生）；仅 sync 可写，并连带写 ingest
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
    if (parsed.interfaceAnimationPreference !== undefined) {
      patch.interfaceAnimationPreference = parsed.interfaceAnimationPreference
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
    // 单一同步：挂/卸监听；开 → ensure + 清跳过；关 → 写跳过 + 停 ensure + 卸监听 + 停对账
    if (typeof patch.chromeBookmarkSyncEnabled === 'boolean') {
      await invalidateChromeBookmarkRepairCompletion()
      await syncChromeBookmarkSyncListenersWithSyncSetting(patch.chromeBookmarkSyncEnabled)
      if (patch.chromeBookmarkSyncEnabled) {
        void clearBookmarkImportDecision().catch(error => {
          logger.warn('Settings', '清除书签导入跳过标记失败', error)
        })
        void ensureChromeBookmarksImported().catch(error => {
          logger.warn('Settings', '开启书签同步后全量/对齐失败', error)
        })
      } else {
        void writeBookmarkImportSkipped().catch(error => {
          logger.warn('Settings', '写入书签导入跳过标记失败', error)
        })
        logger.info('Settings', '已关闭书签同步：ingest 派生关、增量监听已卸载、ensure 不触发')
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

/** 读取托管 Clue LLM 月/日配额（登录或试用令牌；经 ai.hosted_quota 协调核）。 */
export async function handleGetAiHostedQuota(payload?: {
  refresh?: boolean
  forceReason?:
    | 'user_explicit_retry'
    | 'post_checkout_return'
    | 'billing_portal_return'
    | 'sensitive_gate_check'
    | 'auth_401_recovery'
    | 'mutation_reconcile'
}): Promise<GetAiHostedQuotaResponse> {
  const startedAt = flowStart('Settings', '读取托管配额')
  try {
    const accessToken = await getWorkerApiAccessToken()
    if (!accessToken) {
      flowOk('Settings', '读取托管配额', startedAt, { reason: 'not_signed_in' })
      return { ok: false, errorCode: 'AI_HOSTED_QUOTA_AUTH_REQUIRED' }
    }
    const force = Boolean(payload?.refresh)
    const resolved = await resolveHostedQuota(
      force
        ? {
            force: true,
            forceReason: payload?.forceReason ?? 'user_explicit_retry'
          }
        : undefined
    )
    const quota = toHostedQuotaClientSnapshot(resolved.data)
    flowOk('Settings', '读取托管配额', startedAt, {
      tier: quota.tier,
      used: quota.used,
      limit: quota.limit,
      networked: resolved.networked
    })
    return { ok: true, quota }
  } catch (error) {
    // client / 协调核已记分类失败；此处映射 UI 错误码，不猜 0
    const debug = toErrorPayload(error)
    const message = error instanceof Error ? error.message : String(error)
    if (message === 'hosted_quota_auth_required') {
      return { ok: false, errorCode: 'AI_HOSTED_QUOTA_AUTH_REQUIRED' }
    }
    const errorCode = readBrowserOnline() ? 'AI_HOSTED_QUOTA_FAILED' : 'AI_HOSTED_QUOTA_OFFLINE'
    return {
      ok: false,
      errorCode,
      ...(debug ? { error: debug } : {})
    }
  }
}
