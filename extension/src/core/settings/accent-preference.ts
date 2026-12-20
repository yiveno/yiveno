/**
 * Accent 强调色预设（扩展 Appearance；与颜色模式正交）。
 * 偏好存 UserSettings；生效态写 DOM `data-accent`，供 accent.css / 注入面共用。
 */

/** 闭集 Accent 预设 id（与 CSS `data-accent` / i18n 后缀对齐）。 */
export type AccentPreference =
  | 'sage' // 鼠尾草绿（默认 · 与现状零差异）
  | 'blue' // 雾蓝（色相拉大）
  | 'amber' // 琥珀棕（色相拉大）
  | 'rose' // 雾玫瑰（色相拉大）
  | 'violet' // 雾紫（色相拉大）
  | 'graphite' // 石墨灰
  | 'teal' // 青玉（新增 · 与蓝/绿拉开）
  | 'terracotta' // 陶土（新增 · 与琥珀/玫瑰拉开）

/** 八预设有序列表（设置下拉与覆盖完整性测试共用）。 */
export const ACCENT_PREFERENCES = [
  'sage',
  'blue',
  'amber',
  'rose',
  'violet',
  'graphite',
  'teal',
  'terracotta'
] as const satisfies readonly AccentPreference[]

/** 默认：Sage（与 brand.css / dark.css 原强调色一致）。 */
export const DEFAULT_ACCENT_PREFERENCE: AccentPreference = 'sage'

/**
 * 扩展页 / Shadow host 上的 Accent 属性。
 * accent.css 认本属性；浅/深经 light-dark() 跟 color-scheme（由 data-color-scheme 驱动）。
 */
export const ACCENT_DOM_ATTR = 'data-accent' as const

/**
 * 扩展页 localStorage 镜像键（同步可读，供 FOUC 脚本首帧防闪）。
 * 与 chrome.storage 权威并存；缺省按 sage。
 */
export const ACCENT_LOCAL_STORAGE_KEY = 'yiveno.accentPreference' as const

/** 各预设浅/深两态强调三元（Sage 与 brand·dark 原值对齐；其余色相差异加大）。 */
export const ACCENT_TOKEN_VALUES = {
  sage: {
    light: { accent: '#4b6054', accentHover: '#3a4e44', onAccent: '#d8ede2' },
    dark: { accent: '#8fad9c', accentHover: '#a8c4b4', onAccent: '#14201a' }
  },
  blue: {
    light: { accent: '#2a5a8c', accentHover: '#224a73', onAccent: '#d6e8f7' },
    dark: { accent: '#6eb0e8', accentHover: '#88beec', onAccent: '#0f1a24' }
  },
  amber: {
    light: { accent: '#7a4e14', accentHover: '#644010', onAccent: '#f7ecd8' },
    dark: { accent: '#e0b05a', accentHover: '#e6be78', onAccent: '#1a1408' }
  },
  rose: {
    light: { accent: '#8a3048', accentHover: '#71273b', onAccent: '#f7dfe6' },
    dark: { accent: '#e088a0', accentHover: '#e69db1', onAccent: '#1c1014' }
  },
  violet: {
    light: { accent: '#5a3488', accentHover: '#4a2b70', onAccent: '#ebe0f7' },
    dark: { accent: '#b894e0', accentHover: '#c5a7e6', onAccent: '#140f1c' }
  },
  graphite: {
    light: { accent: '#3a4240', accentHover: '#303634', onAccent: '#e4e8e6' },
    dark: { accent: '#a8b2ae', accentHover: '#b8c0bd', onAccent: '#121614' }
  },
  teal: {
    light: { accent: '#1a5f5b', accentHover: '#154e4b', onAccent: '#d5f0ed' },
    dark: { accent: '#5ec4bc', accentHover: '#7bcfc8', onAccent: '#0c1a18' }
  },
  terracotta: {
    light: { accent: '#8a3d28', accentHover: '#713221', onAccent: '#f6e4dc' },
    dark: { accent: '#e09270', accentHover: '#e6a68a', onAccent: '#1a120e' }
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
    value === 'graphite' ||
    value === 'teal' ||
    value === 'terracotta'
  ) {
    return value
  }
  return DEFAULT_ACCENT_PREFERENCE
}
