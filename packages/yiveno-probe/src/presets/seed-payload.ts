/**
 * 种库 payload（与扩展 DEV_SEED_RECALL_PROBE 对齐）。
 */

import type { ProbeGenParams } from '../corpus/diversity'
import type { RecallProbePersonaId } from '../corpus/types'

export type ProbeSeedPayload = {
  replace?: boolean
  personas?: RecallProbePersonaId[]
  diversityBookmarkCount?: number
  diversityExcerptCount?: number
  noiseBookmarkCount?: number
  noiseExcerptCount?: number
  /** 每画像混淆组书签组数（缺省 0） */
  clusterBookmarkCount?: number
  /** 每画像混淆组摘录组数（缺省 0） */
  clusterExcerptCount?: number
  chromeBookmarkSync?: 'all' | 'curated_only'
  enrichCurated?: boolean
  /**
   * diversity / noise / cluster 过程随机种子（可复现）。
   * 缺省由 seeder 使用 DEFAULT_PROBE_FILLER_SEED。
   */
  fillerSeed?: number
  /**
   * diversity 过程参数（弱标题率 / 附注率 / 摘录段数 / 主题集中度）。
   * 缺省由 seeder 使用 DEFAULT_PROBE_GEN_PARAMS；仅影响 diversity，不影响 noise/cluster。
   */
  genParams?: ProbeGenParams
  /** 可选配方 id（写入映射 seedContext，供 runner 历史对账） */
  recipeId?: string
}
