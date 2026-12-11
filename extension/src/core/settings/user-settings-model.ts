/**
 * 用户设置的类型与默认值（无 Zod，供 Side Panel 首帧静态闭包引用）。
 * 校验 / merge 仍在 `user-settings.ts`（含 Zod），由 storage 服务动态或后台路径加载。
 */
import type { UiLocalePreference } from '@/core/i18n/ui-locale'
import type { AccentPreference } from '@/core/settings/accent-preference'
import type { ColorModePreference } from '@/core/settings/color-mode'

/** chrome.storage.local 中的用户设置键。 */
export const USER_SETTINGS_STORAGE_KEY = 'yiveno.userSettings' as const

/** 称呼（preferredName）最大字符数（trim 后）。 */
export const PREFERRED_NAME_MAX_LENGTH = 40

/**
 * 归一化称呼：trim；纯空白 → 空串；超长截断。
 * 空串 = 无称呼（陪伴文案走无名字版本；禁止用 displayName/用户名兜底）。
 */
export function normalizePreferredName(raw: unknown): string {
  if (typeof raw !== 'string') {
    return ''
  }
  const trimmed = raw.trim()
  if (!trimmed) {
    return ''
  }
  return trimmed.length > PREFERRED_NAME_MAX_LENGTH
    ? trimmed.slice(0, PREFERRED_NAME_MAX_LENGTH)
    : trimmed
}

/** 用户可配置项（Settings 页写入）。 */
export type UserSettings = {
  /**
   * 本地称呼：陪伴问候等取名唯一来源。
   * 默认空；只存本机 `yiveno.userSettings`，不进云同步 / 账号画像。
   */
  preferredName: string
  /** 划词后显示保存浮层。 */
  selectionToolbarEnabled: boolean
  /**
   * 是否允许经 Worker 的 AI（线索理解 LLM + Capture enrichment）。
   * 关闭后理解层降级规则；不向模型发送请求。
   */
  aiFeaturesEnabled: boolean
  /**
   * 内容提炼：打开库内已保存页面时，把正文送云端 LLM 摘要并存为摘录。
   * 默认关；须 aiFeaturesEnabled 开才生效。
   */
  contentExtractEnabled: boolean
  /**
   * 是否每周本机巡检书签/摘录 URL 死链（只降权、不删除）。
   */
  linkStatusSweepEnabled: boolean
  /**
   * 是否已授权一次性把 Chrome 书签导入本机 Memory。
   */
  chromeBookmarkIngestEnabled: boolean
  /**
   * 是否持续同步 Chrome 书签。
   */
  chromeBookmarkSyncEnabled: boolean
  /**
   * 只读 MCP beta。
   */
  mcpReadOnlyEnabled: boolean
  /**
   * A 层：是否用本机 Outcome 对做 Hybrid 软升/降权。
   */
  recallOutcomePairSoftAdjustEnabled: boolean
  /**
   * 暗线·本地学习。
   */
  dualThreadLocalLearningEnabled: boolean
  /**
   * 暗线·贡献匿名汇总。
   */
  dualThreadContributeAggregatesEnabled: boolean
  /**
   * 是否参考浏览习惯。
   */
  behaviorHistoryEnabled: boolean
  /**
   * 界面语言偏好。
   */
  uiLocalePreference: UiLocalePreference
  /**
   * 颜色模式：system 跟系统；light / dark 强制。
   * 缺字段（旧数据）按 system，与历史纯媒体查询行为一致。
   */
  colorModePreference: ColorModePreference
  /**
   * Accent 强调色预设（闭集）。
   * 缺字段（旧数据）按 sage，与历史品牌强调色一致。
   */
  accentPreference: AccentPreference
  /**
   * 语音快捷键「听写 → 找 → 高置信自动开新标签」。
   */
  voiceRecallOpenEnabled: boolean
  /**
   * 保存时回响：保存成功后是否查库并浮现相关旧存。
   * 默认开（与历史无开关时行为一致）；关则 SW/content 双早退、不查库。
   */
  captureEchoEnabled: boolean
  /**
   * 语音结果系统通知：关后不再发 chrome.notifications；页内语音横幅仍保留。
   * 默认开；`voiceRecallOpenEnabled` 关则整条语音快捷键停，本开关无意义。
   */
  voiceResultNotificationEnabled: boolean
}

/** 默认用户设置。 */
export const DEFAULT_USER_SETTINGS: UserSettings = {
  preferredName: '',
  selectionToolbarEnabled: true,
  aiFeaturesEnabled: true,
  contentExtractEnabled: false,
  linkStatusSweepEnabled: true,
  chromeBookmarkIngestEnabled: false,
  chromeBookmarkSyncEnabled: false,
  mcpReadOnlyEnabled: false,
  recallOutcomePairSoftAdjustEnabled: true,
  dualThreadLocalLearningEnabled: false,
  dualThreadContributeAggregatesEnabled: false,
  behaviorHistoryEnabled: false,
  uiLocalePreference: 'system' satisfies UiLocalePreference,
  colorModePreference: 'system' satisfies ColorModePreference,
  accentPreference: 'sage' satisfies AccentPreference,
  voiceRecallOpenEnabled: true,
  captureEchoEnabled: true,
  voiceResultNotificationEnabled: true
}
