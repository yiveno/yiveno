import { z } from 'zod'

import type { UserSettings } from '@/core/settings/user-settings-model'
import {
  DEFAULT_USER_SETTINGS,
  normalizePreferredName,
  PREFERRED_NAME_MAX_LENGTH,
  USER_SETTINGS_STORAGE_KEY
} from '@/core/settings/user-settings-model'
import {
  applySelectionToolbarEnabledFalseMigration,
  deriveSelectionToolbarEnabled,
  sanitizeSelectionToolbarActions
} from '@/core/settings/selection-toolbar-actions'

export type { UserSettings } from '@/core/settings/user-settings-model'
export {
  DEFAULT_USER_SETTINGS,
  normalizePreferredName,
  PREFERRED_NAME_MAX_LENGTH,
  USER_SETTINGS_STORAGE_KEY
}

/**
 * 用户可配置项（Settings 页写入）— Zod 校验。
 * 称呼已迁账号资料；旧本机 `preferredName` 键在 parse 时剥离，不回写覆盖账号。
 */
/** 划选动作单条（Zod；读路径先经 sanitize 再入本 schema）。 */
const SelectionToolbarActionConfigSchema = z.object({
  id: z.enum(['save', 'find', 'note']),
  visible: z.boolean()
})

export const UserSettingsSchema = z.object({
  /**
   * 划选浮层是否出现（派生自动作表；schema 仍收 boolean 以便落盘与旧读）。
   */
  selectionToolbarEnabled: z.boolean(),
  /**
   * 划选浮层动作有序表（save / find / note）。
   * 本机存储、不云同步；允许全关。缺字段（旧数据 / merge）→ 默认表。
   */
  selectionToolbarActions: z.array(SelectionToolbarActionConfigSchema).default([
    { id: 'save', visible: true },
    { id: 'find', visible: true },
    { id: 'note', visible: true }
  ]),
  /**
   * 划词保存后自动命题标题（enrichment wantTitle）；默认开（旧数据缺字段同开）。
   */
  selectionAutoTitleEnabled: z.boolean().default(true),
  /**
   * 是否允许经 Worker 的 AI（线索理解 LLM + Capture enrichment）。
   * 关闭后理解层降级规则；不向模型发送请求。
   */
  aiFeaturesEnabled: z.boolean().default(true),
  /**
   * 内容提炼：打开库内已保存页面时，把正文送云端 LLM 摘要并存为摘录。
   * 默认关；须 aiFeaturesEnabled 开才生效（总开关关则不向模型发请求）。
   */
  contentExtractEnabled: z.boolean().default(false),
  /**
   * 是否每周本机巡检书签/摘录 URL 死链（只降权、不删除）。
   * 不联动 aiFeaturesEnabled（巡检不调模型）；默认开。
   */
  linkStatusSweepEnabled: z.boolean().default(true),
  /**
   * 书签灌库内部门闩（**派生**自 sync；非 Settings 用户面独立开关 · ADR-031 批 4）。
   * 开 sync → true；关 sync → false；读路径 parse 强制 ingest=sync；关不删除已入库条目。
   */
  chromeBookmarkIngestEnabled: z.boolean().default(false),
  /**
   * 是否开启 Chrome 书签同步（用户面唯一开关 · ADR-031）。
   * 开 = 全量 ensure + bookmarks.* 跟随 + repair/reconcile；关 = 保留已入库、停跟随。
   */
  chromeBookmarkSyncEnabled: z.boolean().default(false),
  /**
   * 只读 MCP beta（§5.10.5）：关闭后本机 MCP_RECALL_EVIDENCE 与云端 /api/mcp 均拒绝。
   */
  mcpReadOnlyEnabled: z.boolean().default(false),
  /**
   * A 层：是否用本机 Outcome 对做 Hybrid 软升/降权（§7.2 P3）。
   * 关闭后仍保留对缓冲与可清除；不锁死 Recall；Omnibox 本就不走 Outcome。
   */
  recallOutcomePairSoftAdjustEnabled: z.boolean().default(true),
  /**
   * 暗线·本地学习：是否在本机分析遥测并展示学习记录（ADR-027）。
   * 默认关；不控制遥测录制本身（录制始终本机环形缓冲）。
   */
  dualThreadLocalLearningEnabled: z.boolean().default(false),
  /**
   * 暗线·贡献匿名汇总：是否在同意后每日最多一次上传草图计数（ADR-027）。
   * 默认关；须本地学习开 + 已登录才可启用上传；不含线索原文。
   */
  dualThreadContributeAggregatesEnabled: z.boolean().default(false),
  /**
   * 是否参考浏览习惯（读 Chrome history 做本地聚合）。
   * 默认关；关只停读取、不删已聚合数据；有效态见 effectiveEnabled = intent && permissionGranted。
   */
  behaviorHistoryEnabled: z.boolean().default(false),
  /**
   * 界面语言偏好：system 跟浏览器；en / zh_CN 强制。
   * 只影响 UI 文案，不改变 Recall 线索理解语言策略。
   */
  uiLocalePreference: z.enum(['system', 'en', 'zh_CN']).default('system'),
  /**
   * 颜色模式：system 跟系统深浅；light / dark 强制。
   * 旧数据缺字段时 Zod default → system（与历史纯媒体查询一致）。
   */
  colorModePreference: z.enum(['system', 'light', 'dark']).default('system'),
  /**
   * Accent 强调色：闭集八预设；旧数据缺字段 → sage（与历史品牌强调一致）。
   */
  accentPreference: z
    .enum(['sage', 'blue', 'amber', 'rose', 'violet', 'graphite', 'teal', 'terracotta'])
    .default('sage'),
  /**
   * 界面动画：system 跟减动效；on / off 强制。旧数据缺字段 → system。
   */
  interfaceAnimationPreference: z.enum(['system', 'on', 'off']).default('system'),
  /**
   * 语音快捷键「听写 → 找 → 高置信自动开新标签」。
   * 默认开（与 composer 麦克风听写同一浏览器语音服务）；关则按快捷键无动作。
   */
  voiceRecallOpenEnabled: z.boolean().default(true),
  /**
   * 保存时回响：默认开；旧数据缺字段 → true（与历史无开关时一致）。
   */
  captureEchoEnabled: z.boolean().default(true),
  /**
   * 语音结果系统通知：默认开；旧数据缺字段 → true。
   * 关只静音系统通知，页内横幅仍走；总开关 voiceRecallOpenEnabled 关则整条停。
   */
  voiceResultNotificationEnabled: z.boolean().default(true)
})

/**
 * 局部更新 patch（无 .default）。
 * Zod 4：`Schema.partial()` 仍会套用字段 default，会把「未传字段」填成默认值；
 * patch 必须用不带 default 的 schema，避免误写整表。
 */
export const UserSettingsPatchSchema = z.object({
  /**
   * 旧独立总开关（退役派生）。写路径：true 保持当前动作；false → 全取消保序。
   * 新 UI 不再单独写此字段；以 selectionToolbarActions 为准。
   */
  selectionToolbarEnabled: z.boolean().optional(),
  /**
   * 写路径由 handler 再跑 resolveSelectionToolbarActionsForWrite（允许全关）。
   * 此处只收「有 id + boolean visible」的松散数组，未知 id 留给 resolve 丢弃。
   */
  selectionToolbarActions: z
    .array(
      z.object({
        id: z.string(),
        visible: z.boolean()
      })
    )
    .optional(),
  selectionAutoTitleEnabled: z.boolean().optional(),
  aiFeaturesEnabled: z.boolean().optional(),
  contentExtractEnabled: z.boolean().optional(),
  linkStatusSweepEnabled: z.boolean().optional(),
  chromeBookmarkIngestEnabled: z.boolean().optional(),
  chromeBookmarkSyncEnabled: z.boolean().optional(),
  mcpReadOnlyEnabled: z.boolean().optional(),
  recallOutcomePairSoftAdjustEnabled: z.boolean().optional(),
  dualThreadLocalLearningEnabled: z.boolean().optional(),
  dualThreadContributeAggregatesEnabled: z.boolean().optional(),
  behaviorHistoryEnabled: z.boolean().optional(),
  uiLocalePreference: z.enum(['system', 'en', 'zh_CN']).optional(),
  colorModePreference: z.enum(['system', 'light', 'dark']).optional(),
  accentPreference: z
    .enum(['sage', 'blue', 'amber', 'rose', 'violet', 'graphite', 'teal', 'terracotta'])
    .optional(),
  interfaceAnimationPreference: z.enum(['system', 'on', 'off']).optional(),
  voiceRecallOpenEnabled: z.boolean().optional(),
  captureEchoEnabled: z.boolean().optional(),
  voiceResultNotificationEnabled: z.boolean().optional()
})

/** 合并局部更新并校验；划选 enabled 始终由动作表派生。 */
export function mergeUserSettings(
  current: UserSettings,
  patch: Partial<UserSettings>
): UserSettings {
  const merged = { ...current, ...patch }
  if (patch.selectionToolbarActions !== undefined) {
    const actions = sanitizeSelectionToolbarActions(patch.selectionToolbarActions).actions
    merged.selectionToolbarActions = actions
    merged.selectionToolbarEnabled = deriveSelectionToolbarEnabled(actions)
  } else if (patch.selectionToolbarEnabled === false) {
    // 旧独立总开关：全取消保序
    const hidden = applySelectionToolbarEnabledFalseMigration(
      sanitizeSelectionToolbarActions(current.selectionToolbarActions).actions
    )
    merged.selectionToolbarActions = hidden
    merged.selectionToolbarEnabled = false
  } else if (patch.selectionToolbarEnabled === true) {
    const currentActions = sanitizeSelectionToolbarActions(current.selectionToolbarActions).actions
    if (!deriveSelectionToolbarEnabled(currentActions)) {
      const restored = currentActions.map(action => ({ ...action, visible: true }))
      merged.selectionToolbarActions = restored
      merged.selectionToolbarEnabled = true
    } else {
      merged.selectionToolbarEnabled = true
    }
  }
  return UserSettingsSchema.parse(merged)
}

/** 安全解析存储值；失败时回退默认。旧 `preferredName` 键忽略。 */
export function parseUserSettings(value: unknown): UserSettings {
  if (value && typeof value === 'object') {
    const raw = value as Record<string, unknown>
    const merged: Record<string, unknown> = { ...DEFAULT_USER_SETTINGS, ...raw }
    // 存量缺少 sync 时：sync = ingest（旧升级语义）
    if (!('chromeBookmarkSyncEnabled' in raw)) {
      const ingest =
        typeof raw.chromeBookmarkIngestEnabled === 'boolean'
          ? raw.chromeBookmarkIngestEnabled
          : DEFAULT_USER_SETTINGS.chromeBookmarkIngestEnabled
      merged.chromeBookmarkSyncEnabled = ingest
    }
    // ADR-031：只导入（ingest 开 + sync 关）→ 映射为关；数据不动、不重全量
    if (
      'chromeBookmarkSyncEnabled' in raw &&
      raw.chromeBookmarkIngestEnabled === true &&
      raw.chromeBookmarkSyncEnabled === false
    ) {
      merged.chromeBookmarkIngestEnabled = false
      merged.chromeBookmarkSyncEnabled = false
    }
    // 批 4：ingest 收成内部派生——读路径强制 ingest = sync（忽略残留旧值漂移）
    merged.chromeBookmarkIngestEnabled = merged.chromeBookmarkSyncEnabled === true
    // 称呼已跟账号走：剥离本机旧键，避免误当设置源
    delete merged.preferredName
    // 划选动作：未知 id 丢弃、重复去重、缺 find 插第二位；允许全关
    let actionsSanitized = sanitizeSelectionToolbarActions(merged.selectionToolbarActions)
    // 旧总开关 false → 全取消保序（字段退役派生）
    if (raw.selectionToolbarEnabled === false) {
      actionsSanitized = {
        ...actionsSanitized,
        actions: applySelectionToolbarEnabledFalseMigration(actionsSanitized.actions),
        allHidden: true
      }
    }
    merged.selectionToolbarActions = actionsSanitized.actions
    merged.selectionToolbarEnabled = deriveSelectionToolbarEnabled(actionsSanitized.actions)
    const parsed = UserSettingsSchema.safeParse(merged)
    if (parsed.success) {
      return parsed.data
    }
  }
  return { ...DEFAULT_USER_SETTINGS }
}
