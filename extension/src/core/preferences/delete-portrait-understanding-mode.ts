/** 删除单条了解的三选一模式。 */
export type DeletePortraitUnderstandingMode =
  | 'fact_only' // 只删这条了解（默认）
  | 'with_source' // 连源一起删
  | 'suppress_source_type' // 置 invalid + 抑制同 value 同 source type
