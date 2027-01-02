/**
 * 导入拆箱上架：抽样 / 铰链矩阵 / 书架格位 / 闭集文案类型。
 * 动画固定预算 ≤ 2.5s；真实 N/M 只驱动计数与抽样规模，不拉长时长。
 * 箱体正面 = 用户标识；货架顶 = Yiveno logo+字标（无数字；计数只在底栏；导出包裹仍箱体 Yiveno + 面单收件人）。
 */

import { resolveExportParcelRecipientName } from '@/ui/export-parcel-ritual-meta'

/** 宿主经 t() 注入的闭集文案（禁组件内硬编码产品句） */
export type ImportUnboxRitualLabels = {
  regionAria: string
  stageAria: string
  titlePreview: string
  titleAnimating: string
  titleAnimatingWithFails: string
  titleSettled: string
  /** 已取消导入态标题（可选，缺省回退 titleSettled） */
  titleCancelled?: string
  titleUndone: string
  skip: string
  /** 已取消态右上徽标（可选） */
  statusCancelled?: string
  statusUndone: string
  /** 底栏成功：成功上架 N 条（全态同口径；撤销另用 undoneCount） */
  shelvedCount: (count: string) => string
  /** 预览态底栏可选文案：待导入 N 条（缺省回退 shelvedCount） */
  previewNewCount?: (count: string) => string
  /** 撤销态：已撤销 N 条 */
  undoneCount: (count: string) => string
  /** 底栏失败：失败 M 条（重复 X、无法识别 Y）；或仅其一 */
  failedBoth: (total: string, dup: string, unrec: string) => string
  failedDupOnly: (total: string, dup: string) => string
  failedUnrecOnly: (total: string, unrec: string) => string
  /** 明细行原因短名（无计数） */
  failReasonEmptyName: string
  failReasonTooLargeName: string
  notesCount?: (count: string) => string
  failTagAria: string
  failDrawerTitle: string
  failDrawerClose: string
  undo: string
}

/** 与 ExportParcelRitual 同源等距纸箱折翼仿射矩阵（拆箱倒序播放） */
export const IMPORT_UNBOX_FLAP_MATRICES = {
  blInner: [
    'matrix(1, 0, 0, 1, 0, 0)',
    'matrix(0.7857, -0.0664, -0.4285, 0.8671, 0, 0)',
    'matrix(0.5815, -0.2806, -0.837, 0.4387, 0, 0)'
  ],
  blOuter: [
    'matrix(0.8774, -0.4146, -0.2453, 0.1708, 0, 0)',
    'matrix(0.9698, -0.1992, -0.0603, 0.6015, 0, 0)',
    'matrix(1, 0, 0, 1, 0, 0)'
  ],
  frOuter: [
    'matrix(0.2808, 0.1244, -1.4384, 1.2487, 0, 0)',
    'matrix(0.6378, 0.3365, -0.7244, 1.673, 0, 0)',
    'matrix(0.9415, 0.2235, -0.1171, 1.4471, 0, 0)',
    'matrix(1, 0, 0, 1, 0, 0)'
  ],
  brInner: [
    'matrix(1, 0, 0, 1, 0, 0)',
    'matrix(0.8048, 0.0411, 0.3904, 0.9179, 0, 0)',
    'matrix(0.6441, 0.1713, 0.7119, 0.6575, 0, 0)',
    'matrix(0.5682, 0.2732, 0.8635, 0.4536, 0, 0)'
  ],
  brOuter: [
    'matrix(0.8774, 0.4159, 0.2453, 0.1681, 0, 0)',
    'matrix(0.9494, 0.2623, 0.1012, 0.4755, 0, 0)',
    'matrix(0.9924, 0.0977, 0.0152, 0.8047, 0, 0)',
    'matrix(1, 0, 0, 1, 0, 0)'
  ],
  flOuter: [
    'matrix(0.235, -0.0759, 1.5299, 1.1518, 0, 0)',
    'matrix(0.5174, -0.2989, 0.9651, 1.5979, 0, 0)',
    'matrix(0.8078, -0.3299, 0.3843, 1.6597, 0, 0)',
    'matrix(0.9698, -0.1698, 0.0603, 1.3396, 0, 0)',
    'matrix(1, 0, 0, 1, 0, 0)'
  ]
} as const

/** 书架 3 行 × 4 列格位 */
export const IMPORT_UNBOX_CUBBY_COLS = [314, 349, 384, 419] as const
export const IMPORT_UNBOX_CUBBY_ROWS = [53, 99, 145] as const
export const IMPORT_UNBOX_CUBBY_W = 31
export const IMPORT_UNBOX_CUBBY_H = 38

export type ImportUnboxCubby = {
  index: number
  x: number
  y: number
  cx: number
  cy: number
}

export const IMPORT_UNBOX_CUBBIES: readonly ImportUnboxCubby[] = (() => {
  const list: ImportUnboxCubby[] = []
  for (let r = 0; r < IMPORT_UNBOX_CUBBY_ROWS.length; r += 1) {
    for (let c = 0; c < IMPORT_UNBOX_CUBBY_COLS.length; c += 1) {
      const x = IMPORT_UNBOX_CUBBY_COLS[c]!
      const y = IMPORT_UNBOX_CUBBY_ROWS[r]!
      list.push({
        index: r * 4 + c,
        x,
        y,
        cx: x + IMPORT_UNBOX_CUBBY_W / 2,
        cy: y + IMPORT_UNBOX_CUBBY_H / 2
      })
    }
  }
  return list
})()

/** 失败件小摞 3 张落点 */
export const IMPORT_UNBOX_FAIL_LANDINGS = [
  { x: 243, y: 186, rot: -3 },
  { x: 246, y: 180, rot: 2.4 },
  { x: 244, y: 173, rot: -1.6 }
] as const

export type ImportUnboxSampling = {
  /** 成批飞出的成功卡抽样数（≤16）；1 条 = 1 张 */
  sampledSuccessCards: number
  /** 占用格口数（≤12）；与可见卡脊一致 */
  occupiedCubbies: number
  /** 每格书脊层数：小批量 1；中 2；大批量厚叠 3 */
  shelfFillDepth: 0 | 1 | 2 | 3
  /** 货架可见卡脊总数（与底栏计数同比例；大批量封顶 36） */
  visibleShelfCards: number
  /** 固定动画预算（ms），恒 ≤ 2500 */
  totalMs: number
}

/**
 * 按真实导入条数抽样：1 条飞 1 张占 1 格；小批量按条数封顶 16；大批量厚叠满架。
 * 货架可见卡数与底栏条数同比例（小批量 1:1，大批量满架）。
 */
export function resolveImportUnboxSampling(importedCount: number): ImportUnboxSampling {
  const n = Number.isFinite(importedCount) ? Math.max(0, Math.floor(importedCount)) : 0
  if (n <= 0) {
    return {
      sampledSuccessCards: 0,
      occupiedCubbies: 0,
      shelfFillDepth: 0,
      visibleShelfCards: 0,
      totalMs: 2200
    }
  }
  if (n === 1) {
    return {
      sampledSuccessCards: 1,
      occupiedCubbies: 1,
      shelfFillDepth: 1,
      visibleShelfCards: 1,
      totalMs: 2200
    }
  }
  if (n <= 12) {
    return {
      sampledSuccessCards: n,
      occupiedCubbies: n,
      shelfFillDepth: 1,
      visibleShelfCards: n,
      totalMs: 2200
    }
  }
  if (n <= 16) {
    return {
      sampledSuccessCards: n,
      occupiedCubbies: 12,
      shelfFillDepth: 2,
      visibleShelfCards: Math.min(n, 24),
      totalMs: 2300
    }
  }
  if (n < 300) {
    return {
      sampledSuccessCards: 16,
      occupiedCubbies: 12,
      shelfFillDepth: 2,
      visibleShelfCards: 24,
      totalMs: 2360
    }
  }
  return {
    sampledSuccessCards: 16,
    occupiedCubbies: 12,
    shelfFillDepth: 3,
    visibleShelfCards: 36,
    totalMs: 2340
  }
}

export type ImportUnboxFailureItem = {
  line: string
  reason: string
}

/** 失败明细行号：优先 path 短名，否则 #序号 */
export function formatImportUnboxFailureLine(path: string, index: number): string {
  const trimmed = path.trim()
  if (!trimmed) {
    return `#${index + 1}`
  }
  const base = trimmed.split(/[/\\]/).pop() ?? trimmed
  if (base.length <= 24) {
    return base
  }
  return `${base.slice(0, 21)}…`
}

/**
 * 箱体正面用户名：显示名 → 邮箱前缀 → 匿名（与导出面单收件人同源解析）。
 */
export function resolveImportUnboxOwnerLabel(input: {
  displayName?: string | null
  email?: string | null
}): string {
  return resolveExportParcelRecipientName(input)
}

/** 无头像时箱面首字（按码点；空 → ?）。 */
export function resolveImportUnboxOwnerInitial(label: string): string {
  const trimmed = label.trim()
  if (!trimmed) {
    return '?'
  }
  return [...trimmed][0] ?? '?'
}

/** 箱面印刷用户名截断（仿射面窄；尽量完整可见，超出加省略）。 */
export function formatImportUnboxOwnerPrintLabel(label: string, maxChars = 14): string {
  const trimmed = label.trim()
  if (!trimmed) {
    return '?'
  }
  const chars = [...trimmed]
  if (chars.length <= maxChars) {
    return trimmed
  }
  return `${chars.slice(0, Math.max(1, maxChars - 1)).join('')}…`
}

/**
 * 底栏失败句：失败 M 条（重复 X 条、无法识别 Y 条）；0 不计；双分齐全或仅其一。
 */
export function formatImportUnboxFooterFailLabel(
  duplicateCount: number,
  unrecognizedCount: number,
  labels: Pick<ImportUnboxRitualLabels, 'failedBoth' | 'failedDupOnly' | 'failedUnrecOnly'>
): string {
  const dup = Number.isFinite(duplicateCount) ? Math.max(0, Math.floor(duplicateCount)) : 0
  const unrec = Number.isFinite(unrecognizedCount) ? Math.max(0, Math.floor(unrecognizedCount)) : 0
  const total = dup + unrec
  if (total <= 0) {
    return ''
  }
  if (dup > 0 && unrec > 0) {
    return labels.failedBoth(String(total), String(dup), String(unrec))
  }
  if (dup > 0) {
    return labels.failedDupOnly(String(total), String(dup))
  }
  return labels.failedUnrecOnly(String(total), String(unrec))
}
