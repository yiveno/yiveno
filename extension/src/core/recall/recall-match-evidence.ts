/**
 * 单张 Recall 结果卡的结构化判定证据（只读透出已算信号，零排序副作用）。
 * 供展示层逐维渲染「对上行 + 差异行」，不再反查原文或猜测槽位。
 */

/** 单词在某字段上的命中形态（闭集）。 */
export type RecallFieldHitKind =
  | 'exact' // 精确子串 / 词边界 / compact / host 命中
  | 'inflection' // 拉丁屈折变体命中（disagreed ↔ disagree）
  | 'acronym' // 原文形态缩写命中（JavaScript ↔ js）
  | 'fuzzy' // 短词编辑距离模糊命中
  | 'bridge' // 跨语言 / 下位词桥接命中

/** 单字段上的一条结构化命中词记录。 */
export interface RecallFieldTermHit {
  /** 命中的查询词（原词或 bridge 词） */
  term: string
  /** 命中形态 */
  kind: RecallFieldHitKind
}

/** 命中时间源：savedAt（统一 resolveMemoryItemSavedAtIso）或 lastOpenedAt。 */
export type RecallTimeMatchSource = 'savedAt' | 'lastOpenedAt'

/**
 * 单卡时间维结构化比对（仅本轮 parsed 含 9 标签相对时间窗时填充；
 * 绝对日期/季节/事件型线索不填，行为合成卡不填）。
 */
export interface RecallTimeEvidence {
  /** 用户表达的相对时间目标标签（9 标签闭集，如 last_week） */
  targetLabel: string
  /** 目标时间窗起点（ISO） */
  targetFrom: string
  /** 目标时间窗终点（ISO） */
  targetTo: string
  /** 该条目是否落在目标时间窗内 */
  inRange: boolean
  /** 落窗时命中的时间源；未落窗时省略 */
  matchedSource?: RecallTimeMatchSource
  /** 统一口径的条目保存时刻 ISO（resolveMemoryItemSavedAtIso） */
  savedAtIso?: string
  /** 条目最近打开时刻 ISO（可选） */
  lastOpenedAtIso?: string
  /** 判定基准时钟 ms（用于计算距今相对时长） */
  nowMs?: number
  /** 是否经 timeSoftReopen 或 relatedGuess 跨窗放宽 */
  relaxed?: boolean
}

/** 单卡标题/正文/来源维的客观词面缺失与显式 host 差异信号。 */
export interface RecallDimensionGaps {
  /** 非 host 内容词中未在标题字段命中的词（仅条目有可见标题时填充） */
  titleMissingTerms?: string[]
  /** 非 host 内容词中未在摘录正文命中的词（书签永不填充） */
  bodyMissingTerms?: string[]
  /** 显式 host 形态词（looksLikeRecallHostClue）与条目实际域名不一致时的差异 */
  sourceHostMismatch?: {
    expectedHost: string
    actualDomain: string
  }
}

/** 单卡结构化命中/差异证据。 */
export interface RecallMatchEvidence {
  /** 字段名 → 命中词与形态列表 */
  fieldHits?: Record<string, RecallFieldTermHit[]>
  /** 当前标签页同域 boost 命中的实际域名 */
  currentTabDomain?: string
  /** 时间维结构化比对 */
  time?: RecallTimeEvidence
  /** 各维客观词面缺失与显式 host 差异 */
  gaps?: RecallDimensionGaps
}

const HIT_KIND_PRIORITY: Record<RecallFieldHitKind, number> = {
  exact: 5,
  acronym: 4,
  inflection: 3,
  bridge: 2,
  fuzzy: 1
}

/**
 * 合并单字段命中词：按归一化词面去重，保留更强形态，且用长短语覆盖被其包含的同态短词碎片。
 */
export function mergeFieldTermHits(
  existing: readonly RecallFieldTermHit[] | undefined,
  incoming: readonly RecallFieldTermHit[]
): RecallFieldTermHit[] {
  const byKey = new Map<string, RecallFieldTermHit>()
  for (const entry of [...(existing ?? []), ...incoming]) {
    const term = entry.term.trim()
    if (!term) {
      continue
    }
    const key = term.toLowerCase()
    const prev = byKey.get(key)
    if (!prev || HIT_KIND_PRIORITY[entry.kind] > HIT_KIND_PRIORITY[prev.kind]) {
      byKey.set(key, { term, kind: entry.kind })
    }
  }
  return [...byKey.values()]
}

/** 浅合并两份 fieldHits 映射（不修改入参）。 */
export function mergeFieldHitsMaps(
  base: Record<string, RecallFieldTermHit[]> | undefined,
  extra: Record<string, RecallFieldTermHit[]> | undefined
): Record<string, RecallFieldTermHit[]> | undefined {
  if (!base && !extra) {
    return undefined
  }
  const out: Record<string, RecallFieldTermHit[]> = {}
  for (const source of [base, extra]) {
    if (!source) {
      continue
    }
    for (const [field, hits] of Object.entries(source)) {
      if (!hits || hits.length === 0) {
        continue
      }
      const merged = mergeFieldTermHits(out[field], hits)
      if (merged.length > 0) {
        out[field] = merged
      }
    }
  }
  return Object.keys(out).length > 0 ? out : undefined
}
