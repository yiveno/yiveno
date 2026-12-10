/**
 * 容量压测 harness 冻结常量（批 1 · 设计点）。
 * 阈值预注册见 thresholds.ts；跑完禁止改阈值迁就结果。
 * 合成语料 ≠ 真实用户分布。
 */

/** 主种子：语料 / 线索 / 命题同源派生。 */
export const CAPACITY_SEED = 20261210 as const

/** 生产 bge-m3 维；压测 fake embedding 必须同形 number[]，禁偷换紧凑格式。 */
export const CAPACITY_EMBEDDING_DIM = 1024 as const

/** 与生产一致的模型 id 标注（向量本身为 fake）。 */
export const CAPACITY_EMBEDDING_MODEL = '@cf/baai/bge-m3' as const

/** fake embedding 策略版本（写入冻结清单）。 */
export const CAPACITY_FAKE_EMBED_STRATEGY = 'hash-mulberry-cluster-mix-v1' as const

/** 冻结「现在」：2026-12-10 12:00 UTC。 */
export const CAPACITY_NOW_ISO = '2026-12-10T12:00:00.000Z' as const
export const CAPACITY_NOW_MS = Date.parse(CAPACITY_NOW_ISO)

/** 时间跨度：3 年（天）。 */
export const CAPACITY_SPAN_DAYS = 365 * 3

/** Owner / profile 固定 UUID（确定性）。 */
export const CAPACITY_OWNER_ID = 'c0a1c100-ca10-4110-8110-c0a1c100ca10' as const
export const CAPACITY_PROFILE_ID = 'c0a1c101-ca10-4111-8111-c0a1c101ca11' as const

/**
 * 阶梯规模（条目数）。
 * - baseline_1k：按设计点 1:3 摘录/书签比例缩放
 * - design：设计点对齐态
 */
export const CAPACITY_LADDER = {
  baseline_1k: { excerpts: 250, bookmarks: 750, label: '1k 基线态' },
  design: { excerpts: 5000, bookmarks: 15000, label: '设计点对齐态' }
} as const

export type CapacityLadderId = keyof typeof CAPACITY_LADDER

/** Recall 线索配额（合计 500）。 */
export const CAPACITY_CLUE_QUOTA = {
  exact: 100, // 精确 20%
  semiVague: 125, // 半模糊 25%
  vagueAssociative: 125, // 模糊联想 25%
  falseMemory: 75, // 错误记忆 15%
  negative: 75 // 负例 15%
} as const

/** 负例中同簇硬负例最低占比。 */
export const CAPACITY_HARD_NEGATIVE_MIN_RATIO = 0.6

/** P0 回响专项：200 条新保存摘录。 */
export const CAPACITY_ECHO_QUOTA = {
  anchored: 140, // 7 天前旧存有明确相关锚点
  novel: 60 // 全新主题测误打扰
} as const

/** 主题簇份额：Top5=50% / 次级15=30% / 长尾=20%。 */
export const CAPACITY_CLUSTER_SHARE = {
  top5: 0.5,
  mid15: 0.3,
  longTail: 0.2
} as const

/** 簇内近重复目标率（闭区间中点 12.5%）。 */
export const CAPACITY_NEAR_DUP_RATE = 0.125

/** 书签「近似标题不同 URL」占书签比例约 3%。 */
export const CAPACITY_SIMILAR_TITLE_DIFF_URL_RATE = 0.03

/** 语言份额。 */
export const CAPACITY_LANG_SHARE = {
  en: 0.7,
  zh: 0.25,
  mixed: 0.05
} as const

/** 附注率。 */
export const CAPACITY_NOTE_RATE = 0.25

/** 摘录长度对数正态目标（chars）。 */
export const CAPACITY_EXCERPT_LEN = {
  p50: 350,
  p90: 1500,
  p99: 4000
} as const

/** 书签 Day-0 脉冲注入占比。 */
export const CAPACITY_BOOKMARK_DAY0_PULSE_RATE = 0.6

/** 至少 85% 条目年龄 > 7 天。 */
export const CAPACITY_MIN_OLD_RATIO = 0.85

/** 现实不均态：仅最近 30% 摘录已编译命题。 */
export const CAPACITY_UNEVEN_PROPOSITION_RECENT_SHARE = 0.3

/** 命题覆盖模式。 */
export type CapacityPropositionMode =
  | 'full' // 全覆盖态
  | 'uneven' // 现实不均态

export const CAPACITY_PROPOSITION_MODES: readonly CapacityPropositionMode[] = [
  'full',
  'uneven'
] as const
