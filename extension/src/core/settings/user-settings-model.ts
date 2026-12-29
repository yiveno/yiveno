/**
 * 用户设置的类型与默认值（无 Zod，供 Side Panel 首帧静态闭包引用）。
 * 校验 / merge 仍在 `user-settings.ts`（含 Zod），由 storage 服务动态或后台路径加载。
 *
 * 称呼（preferredName）已迁至账号资料（profiles.preferred_name），不在本机设置表。
 */
import type { UiLocalePreference } from '@/core/i18n/ui-locale'
import type { AccentPreference } from '@/core/settings/accent-preference'
import type { ColorModePreference } from '@/core/settings/color-mode'
import type { InterfaceAnimationPreference } from '@/core/settings/interface-animation'
import { STORAGE_KEYS } from '@yiveno/types'
import {
  DEFAULT_SELECTION_TOOLBAR_ACTIONS,
  type SelectionToolbarActionConfig
} from '@/core/settings/selection-toolbar-actions'

export { normalizePreferredName, PREFERRED_NAME_MAX_LENGTH } from '@/core/identity/preferred-name'

/** chrome.storage.local 中的用户设置键。 */
export const USER_SETTINGS_STORAGE_KEY = STORAGE_KEYS.USER_SETTINGS

/** 用户可配置项（Settings 页写入）。 */
export type UserSettings = {
  /**
   * 划选浮层是否出现（**派生**自 selectionToolbarActions：任一可见 = true）。
   * 旧独立总开关已退役；读路径由动作表推导，写路径随动作表同步。
   */
  selectionToolbarEnabled: boolean
  /**
   * 划选浮层动作有序表（save / find / note；均可隐藏可换位）。
   * 本机 `chrome.storage.local`，不云同步；允许全关（= 关闭菜单）。
   */
  selectionToolbarActions: SelectionToolbarActionConfig[]
  /**
   * 划词保存后是否自动命题标题（异步 enrichment wantTitle）。
   * 默认开；关则落库 derived 首句标题、不向模型要标题（手动录入弹窗不受影响）。
   */
  selectionAutoTitleEnabled: boolean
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
   * 书签灌库内部门闩（派生自 sync；非用户面独立开关 · ADR-031）。
   */
  chromeBookmarkIngestEnabled: boolean
  /**
   * 是否开启 Chrome 书签同步（用户面唯一开关 · ADR-031）。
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
   * 界面动画：system 跟减动效；on / off 强制。
   * 缺字段（旧数据）按 system（无减动效时 = 开）。
   */
  interfaceAnimationPreference: InterfaceAnimationPreference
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
  selectionToolbarEnabled: true,
  selectionToolbarActions: DEFAULT_SELECTION_TOOLBAR_ACTIONS.map(action => ({ ...action })),
  selectionAutoTitleEnabled: true,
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
  interfaceAnimationPreference: 'system' satisfies InterfaceAnimationPreference,
  voiceRecallOpenEnabled: true,
  captureEchoEnabled: true,
  voiceResultNotificationEnabled: true
}
