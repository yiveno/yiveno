/**
 * 共享纸箱 ParcelBox 契约：导出封箱 / 导入拆箱同构箱体。
 * 姿态由仪式编排经 data-part 驱动；本文件只定 props 闭集。
 */

/** 正面标记：品牌字标 或 用户头像/首字+名；侧面统一棱钻+贵重物品印框 */
export type ParcelBoxMark =
  | {
      kind: 'brand'
      /** 侧面贵重物品印章文案（经 i18n 传入；默认 VALUABLE） */
      valuableLabel?: string
    }
  | {
      kind: 'owner'
      /** 读屏完整名 */
      label: string
      /** 箱面印刷短名 */
      printLabel: string
      /** 无头像时的首字 */
      initial: string
      avatarUrl?: string
      /** 头像加载失败后回退首字 */
      avatarBroken?: boolean
      /** 侧面贵重物品印章文案（与 brand 同口径；默认 VALUABLE） */
      valuableLabel?: string
    }

/**
 * 箱盖/胶带语义态（data-state 钩子）；具体矩阵仍由仪式 WAAPI 写 data-part。
 * sealed=封好 · opening=正在拆 · open=开盖 · closing=正在合
 */
export type ParcelBoxState = 'sealed' | 'opening' | 'open' | 'closing'

/**
 * 舞台尺寸：
 * - export：原生 154 心坐标；2× 由导出面板 zoom 承担
 * - import：落位 translate(126,136)×0.8，阴影用导入几何
 */
export type ParcelBoxSize = 'export' | 'import'

/** 编排可 query 的箱体 data-part 闭集（两仪式共用） */
export const PARCEL_BOX_DATA_PARTS = [
  'ground-shadow',
  'parcel-assembly',
  'flap-bl-in',
  'flap-br-in',
  'cavity',
  'flap-bl-out',
  'flap-fr-out',
  'flap-br-out',
  'flap-fl-out',
  'seam-crease',
  'tape-top',
  'tape-tongue',
  'tape-curl'
] as const
