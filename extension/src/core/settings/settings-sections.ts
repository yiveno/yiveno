/** 设置页左侧分区 id（与 `?section=` 一致）。 */
export type SettingsSectionId =
  | 'account' // 账户：资料 / 登录 / 退出 / 删除账户
  | 'plan_usage' // 使用情况：套餐 / 配额 / 金库资产
  | 'sync' // 同步：云同步开关 / 立即同步 / 卸载前提示
  | 'capture' // 保存与导入：划词浮层 / 书签灌库
  | 'shortcuts' // 快捷键：展示绑定；改键跳转 Chrome 原生页
  | 'ai' // AI：开关与模型说明
  | 'personalization' // 偏好与了解：亲写说明 / AI 导入 / 画像管理 / 导出
  | 'appearance' // 外观：颜色模式（system / light / dark）；预留强调色等
  | 'reminders' // 提醒：保存时回响 / 语音系统通知静音 / 安全底线始终提醒说明
  | 'privacy' // 隐私与学习：说明卡 / MCP / 本机适应 / 浏览行为
  | 'data_management' // 数据管理：备份 / 清空本机 / 删云端记忆
  | 'help_legal' // 帮助与法律：FAQ / 联系支持 / 定价 / 隐私政策 / 服务条款
  | 'language' // 界面语言：system / en / zh_CN

/** 左栏分组文案 key（由 UI `t()` 解析）。 */
export type SettingsNavGroupLabelKey =
  'settings_nav_group_account' | 'settings_nav_group_app' | 'settings_nav_group_data_support'

/**
 * 设置左栏导航图标登记名（字面量对齐 `AppIconName`；
 * core 不依赖 infrastructure，由 UI 组装时传入 AppSectionTabs）。
 */
export type SettingsSectionIconName =
  | 'account_circle' // 账户
  | 'gauge' // 使用情况
  | 'refresh' // 同步
  | 'inbox' // 保存与导入
  | 'sparkles' // AI
  | 'user' // 偏好与了解
  | 'keyboard' // 快捷键
  | 'contrast' // 外观
  | 'bell' // 提醒
  | 'globe' // 界面语言
  | 'shield' // 隐私与学习
  | 'database' // 数据管理
  | 'info' // 帮助与法律

/** 设置分区文案 key（由 UI `t()` 解析；core 不依赖 chrome）。 */
export interface SettingsSectionTabDef {
  id: SettingsSectionId
  labelKey:
    | 'settings_tab_account'
    | 'settings_tab_plan_usage'
    | 'settings_tab_sync'
    | 'settings_tab_capture_import'
    | 'settings_tab_shortcuts'
    | 'settings_tab_ai'
    | 'settings_tab_personalization'
    | 'settings_tab_appearance'
    | 'settings_tab_reminders'
    | 'settings_tab_privacy_learning'
    | 'settings_tab_data_management'
    | 'settings_tab_help_legal'
    | 'settings_tab_language'
  /** 左栏装饰图标（纯视觉）。 */
  icon: SettingsSectionIconName
  /** 该项为组内首栏时带分组标题；其余项省略。 */
  groupLabelKey?: SettingsNavGroupLabelKey
}

/** 默认分区：保存与导入。 */
export const DEFAULT_SETTINGS_SECTION: SettingsSectionId = 'capture'

/**
 * Settings 深链 hash：滚到书签持续同步开关（Side Panel 空库「同步书签」链接）。
 * 对应 DOM `id`；打开 `settings.html#…`（capture 为默认分区，无需 `?section=`）。
 */
export const SETTINGS_HASH_CHROME_BOOKMARK_SYNC = 'chrome-bookmark-sync' as const

/** Settings 深链 hash：滚到浏览记录导入（偏好空态「去设置导入」）。 */
export const SETTINGS_HASH_BEHAVIOR_IMPORT = 'behavior-history-import' as const

/** Settings 深链 hash：滚到账户区设备列表（安全行入口）。 */
export const SETTINGS_HASH_ACCOUNT_DEVICES = 'account-devices' as const

/** URL 查询参数：设置分区（刷新后恢复）。 */
export const SETTINGS_SECTION_QUERY_KEY = 'section'

/**
 * 设置左侧分区定义（顺序即侧栏顺序）。
 * 组「账户」→ 组「应用」→ 组「数据与支持」。
 */
export const SETTINGS_SECTION_TABS: readonly SettingsSectionTabDef[] = [
  {
    id: 'account',
    labelKey: 'settings_tab_account',
    icon: 'account_circle',
    groupLabelKey: 'settings_nav_group_account'
  },
  { id: 'plan_usage', labelKey: 'settings_tab_plan_usage', icon: 'gauge' },
  { id: 'sync', labelKey: 'settings_tab_sync', icon: 'refresh' },
  {
    id: 'capture',
    labelKey: 'settings_tab_capture_import',
    icon: 'inbox',
    groupLabelKey: 'settings_nav_group_app'
  },
  { id: 'ai', labelKey: 'settings_tab_ai', icon: 'sparkles' },
  { id: 'personalization', labelKey: 'settings_tab_personalization', icon: 'user' },
  { id: 'shortcuts', labelKey: 'settings_tab_shortcuts', icon: 'keyboard' },
  { id: 'appearance', labelKey: 'settings_tab_appearance', icon: 'contrast' },
  { id: 'reminders', labelKey: 'settings_tab_reminders', icon: 'bell' },
  { id: 'language', labelKey: 'settings_tab_language', icon: 'globe' },
  {
    id: 'privacy',
    labelKey: 'settings_tab_privacy_learning',
    icon: 'shield',
    groupLabelKey: 'settings_nav_group_data_support'
  },
  { id: 'data_management', labelKey: 'settings_tab_data_management', icon: 'database' },
  { id: 'help_legal', labelKey: 'settings_tab_help_legal', icon: 'info' }
] as const

/**
 * 旧深链别名 → 现分区。
 * `account_sync` → 账户；`usage` → 保存与导入（勿改指 plan_usage）；
 * `data` → 数据管理；`help` / `legal` → 帮助与法律。
 */
const LEGACY_SECTION_ALIASES: Readonly<Record<string, SettingsSectionId>> = {
  account_sync: 'account',
  usage: 'capture',
  data: 'data_management',
  help: 'help_legal',
  legal: 'help_legal'
}

/** 解析分区定义；非法值回退默认「保存与导入」（勿用侧栏首项 account）。 */
export function resolveSettingsSectionTab(id: string | null | undefined): SettingsSectionTabDef {
  const normalized = id == null ? '' : (LEGACY_SECTION_ALIASES[id] ?? id)
  const found = SETTINGS_SECTION_TABS.find(tab => tab.id === normalized)
  if (found) {
    return found
  }
  return SETTINGS_SECTION_TABS.find(tab => tab.id === DEFAULT_SETTINGS_SECTION)!
}

/** search 是否显式带了 section（用于冲突时是否自动跳转）。 */
export function hasSettingsSectionInLocationSearch(search: string): boolean {
  const normalized = search.startsWith('?') ? search.slice(1) : search
  const value = new URLSearchParams(normalized).get(SETTINGS_SECTION_QUERY_KEY)
  return value != null && value.trim().length > 0
}

/** 从 location.search 解析设置分区。 */
export function parseSettingsSectionFromLocationSearch(search: string): SettingsSectionId {
  const normalized = search.startsWith('?') ? search.slice(1) : search
  const value = new URLSearchParams(normalized).get(SETTINGS_SECTION_QUERY_KEY)
  return resolveSettingsSectionTab(value).id
}

/**
 * 将设置分区写入 search 字符串。
 * 默认「保存与导入」时去掉 section，避免多余 `?section=capture`。
 */
export function buildSettingsSectionLocationSearch(
  section: SettingsSectionId,
  currentSearch = ''
): string {
  const normalized = currentSearch.startsWith('?') ? currentSearch.slice(1) : currentSearch
  const params = new URLSearchParams(normalized)
  if (section === DEFAULT_SETTINGS_SECTION) {
    params.delete(SETTINGS_SECTION_QUERY_KEY)
  } else {
    params.set(SETTINGS_SECTION_QUERY_KEY, section)
  }
  const query = params.toString()
  return query ? `?${query}` : ''
}
