/**
 * Accent 强调色预设（扩展 Appearance；与颜色模式正交）。
 * 偏好存 UserSettings；生效态写 DOM `data-accent`，供 accent.css / 注入面共用。
 */

/** 闭集 Accent 预设 id（与 CSS `data-accent` / i18n 后缀对齐）。 */
export type AccentPreference =
  | 'sage' // 鼠尾草绿（默认 · 与现状零差异）
  | 'blue' // 雾蓝
  | 'amber' // 琥珀棕
  | 'rose' // 雾玫瑰
  | 'violet' // 雾紫
  | 'graphite' // 石墨灰

/** 六预设有序列表（设置下拉与覆盖完整性测试共用）。 */
export const ACCENT_PREFERENCES = [
  'sage',
  'blue',
  'amber',
  'rose',
  'violet',
  'graphite'
] as const satisfies readonly AccentPreference[]

/** 默认：Sage（与 brand.css / dark.css 原强调色一致）。 */
export const DEFAULT_ACCENT_PREFERENCE: AccentPreference = 'sage'

/**
 * 扩展页 / Shadow host 上的 Accent 属性。
 * accent.css 只认本属性 × `data-color-scheme`。
 */
export const ACCENT_DOM_ATTR = 'data-accent' as const

/**
 * 扩展页 localStorage 镜像键（同步可读，供 FOUC 脚本首帧防闪）。
 * 与 chrome.storage 权威并存；缺省按 sage。
 */
export const ACCENT_LOCAL_STORAGE_KEY = 'yiveno.accentPreference' as const

/** 各预设浅/深两态强调三元（与 accent.css / brand·dark Sage 原值对齐）。 */
export const ACCENT_TOKEN_VALUES = {
  sage: {
    light: { accent: '#4b6054', accentHover: '#3a4e44', onAccent: '#d8ede2' },
    dark: { accent: '#8fad9c', accentHover: '#a8c4b4', onAccent: '#14201a' }
  },
  blue: {
    light: { accent: '#455a6e', accentHover: '#36485a', onAccent: '#dce8f0' },
    dark: { accent: '#8aa3b8', accentHover: '#a3bbcc', onAccent: '#141c24' }
  },
  amber: {
    light: { accent: '#6f5638', accentHover: '#58442c', onAccent: '#f3e9d8' },
    dark: { accent: '#c4a574', accentHover: '#d4bc94', onAccent: '#1a1610' }
  },
  rose: {
    light: { accent: '#6e4a52', accentHover: '#583b42', onAccent: '#f0e2e5' },
    dark: { accent: '#c49aa3', accentHover: '#d4b4ba', onAccent: '#1e1416' }
  },
  violet: {
    light: { accent: '#564a66', accentHover: '#453b52', onAccent: '#e8e2ef' },
    dark: { accent: '#a89ab8', accentHover: '#c0b2cc', onAccent: '#18141c' }
  },
  graphite: {
    light: { accent: '#4a524e', accentHover: '#3b423e', onAccent: '#e2e6e4' },
    dark: { accent: '#9aa4a0', accentHover: '#b4bcb8', onAccent: '#161a18' }
  }
} as const satisfies Record<
  AccentPreference,
  Record<'light' | 'dark', { accent: string; accentHover: string; onAccent: string }>
>

/** 解析未知值为 Accent；非法 / 缺省 → sage。 */
export function parseAccentPreference(value: unknown): AccentPreference {
  if (
    value === 'sage' ||
    value === 'blue' ||
    value === 'amber' ||
    value === 'rose' ||
    value === 'violet' ||
    value === 'graphite'
  ) {
    return value
  }
  return DEFAULT_ACCENT_PREFERENCE
}
