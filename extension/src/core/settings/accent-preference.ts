import { STORAGE_KEYS } from '@yiveno/types'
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
export const ACCENT_LOCAL_STORAGE_KEY = STORAGE_KEYS.ACCENT_PREFERENCE

/** 各预设浅/深强调三元 + surface 染色三档（HCT 构建期；与 accent.css / dark.css 同源）。 */
export const ACCENT_TOKEN_VALUES = {
  sage: {
    light: {
      accent: '#4c6155',
      accentHover: '#3e5247',
      onAccent: '#dff7e7',
      surface: '#f0f3ee',
      surfaceCard: '#ffffff',
      border: '#ced8cb',
      surfaceRaised: '#f4f6f3'
    },
    dark: {
      accent: '#b5ccbd',
      accentHover: '#cbe2d3',
      onAccent: '#0b1f16',
      surface: '#1c2420',
      surfaceCard: '#222b26',
      border: '#3d4a42',
      surfaceRaised: '#252e29'
    }
  },
  blue: {
    light: {
      accent: '#326193',
      accentHover: '#205284',
      onAccent: '#eaf1ff',
      surface: '#f2f2f6',
      surfaceCard: '#fffdff',
      border: '#d0d5e0',
      surfaceRaised: '#f6f5f8'
    },
    dark: {
      accent: '#a0c9ff',
      accentHover: '#c8dfff',
      onAccent: '#001c37',
      surface: '#1f2328',
      surfaceCard: '#252930',
      border: '#414752',
      surfaceRaised: '#292d34'
    }
  },
  amber: {
    light: {
      accent: '#805319',
      accentHover: '#70450b',
      onAccent: '#ffeedf',
      surface: '#fcf0e7',
      surfaceCard: '#fffdff',
      border: '#e6d2c0',
      surfaceRaised: '#fef4ec'
    },
    dark: {
      accent: '#f7bb77',
      accentHover: '#ffd6ab',
      onAccent: '#2b1700',
      surface: '#292118',
      surfaceCard: '#31271d',
      border: '#534435',
      surfaceRaised: '#352b22'
    }
  },
  rose: {
    light: {
      accent: '#9c3e56',
      accentHover: '#8a3048',
      onAccent: '#ffecee',
      surface: '#fdeff0',
      surfaceCard: '#fffdff',
      border: '#e8cfd2',
      surfaceRaised: '#fff3f3'
    },
    dark: {
      accent: '#ffb1c0',
      accentHover: '#ffd1d8',
      onAccent: '#3f0016',
      surface: '#2b1f21',
      surfaceCard: '#332628',
      border: '#564245',
      surfaceRaised: '#362a2c'
    }
  },
  violet: {
    light: {
      accent: '#724ca1',
      accentHover: '#633d91',
      onAccent: '#f9edff',
      surface: '#f7f0f6',
      surfaceCard: '#fffdff',
      border: '#dbd2e0',
      surfaceRaised: '#faf4f8'
    },
    dark: {
      accent: '#d9b9ff',
      accentHover: '#ead5ff',
      onAccent: '#2a0054',
      surface: '#252128',
      surfaceCard: '#2c2730',
      border: '#4b4451',
      surfaceRaised: '#302c33'
    }
  },
  graphite: {
    light: {
      accent: '#545c5a',
      accentHover: '#464e4c',
      onAccent: '#eaf3ef',
      surface: '#eff3f1',
      surfaceCard: '#fefefc',
      border: '#cad8d4',
      surfaceRaised: '#f4f6f4'
    },
    dark: {
      accent: '#c0c8c5',
      accentHover: '#d6dfdc',
      onAccent: '#151d1b',
      surface: '#1b2422',
      surfaceCard: '#212b29',
      border: '#3b4a47',
      surfaceRaised: '#262f2d'
    }
  },
  teal: {
    light: {
      accent: '#266864',
      accentHover: '#125956',
      onAccent: '#bcfdf7',
      surface: '#eff3f1',
      surfaceCard: '#fefefc',
      border: '#cad8d6',
      surfaceRaised: '#f4f6f5'
    },
    dark: {
      accent: '#92d2cd',
      accentHover: '#a8e9e3',
      onAccent: '#00201e',
      surface: '#1b2423',
      surfaceCard: '#212b2a',
      border: '#3b4a48',
      surfaceRaised: '#262f2e'
    }
  },
  terracotta: {
    light: {
      accent: '#974731',
      accentHover: '#853924',
      onAccent: '#ffede9',
      surface: '#feefeb',
      surfaceCard: '#fffdff',
      border: '#eacfc9',
      surfaceRaised: '#fff3f0'
    },
    dark: {
      accent: '#ffb5a1',
      accentHover: '#ffd3c8',
      onAccent: '#3b0800',
      surface: '#2b1f1c',
      surfaceCard: '#342622',
      border: '#57423d',
      surfaceRaised: '#372a27'
    }
  }
} as const satisfies Record<
  AccentPreference,
  Record<
    'light' | 'dark',
    {
      accent: string
      accentHover: string
      onAccent: string
      surface: string
      surfaceCard: string
      border: string
      surfaceRaised: string
    }
  >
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
