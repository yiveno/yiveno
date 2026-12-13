/**
 * Chrome 书签同步同意决策：准备界面决策态与冷启动 Gate import 步可见性。
 * 纯函数；无 storage / Chrome 依赖。
 */

/** 准备界面书签同步决策（由 sync 开关 × 首次全量状态 × 跳过标记派生）。 */
export type ChromeBookmarkImportDecisionState =
  | 'not_chosen' // 尚未选同意或跳过
  | 'skipped' // 用户跳过
  | 'waiting' // 已开 sync，等待首次全量进度落盘
  | 'importing' // 首次全量进行中
  | 'completed' // 首次全量完成
  | 'failed' // 首次全量失败

/**
 * 由 sync 开关、首次全量状态与跳过标记推导决策态。
 * 判定顺序写死：completed → running → failed → syncEnabled(waiting) → skipped → not_chosen。
 */
export function resolveChromeBookmarkImportDecision(input: {
  syncEnabled: boolean
  importStatus?: 'pending' | 'running' | 'completed' | 'failed' | null
  skipped: boolean
}): ChromeBookmarkImportDecisionState {
  const status = input.importStatus ?? null
  if (status === 'completed') {
    return 'completed'
  }
  if (status === 'running') {
    return 'importing'
  }
  if (status === 'failed') {
    return 'failed'
  }
  if (input.syncEnabled) {
    // pending 与 null 均算等待真实进度
    return 'waiting'
  }
  if (input.skipped) {
    return 'skipped'
  }
  return 'not_chosen'
}

/** 冷启动 Gate 三步清单中 import 步：隐藏 / 进行中 / 已完成。 */
export type ColdStartImportStepState = 'hidden' | 'active' | 'done'

/**
 * Gate import 步可见性：仅真实处于 import 阶段才 active；
 * 后续阶段且导入已 completed 才 done；其余 hidden（含从未导入）。
 */
export function resolveColdStartImportStepState(input: {
  pipelineStage?: string | null
  importStatus?: string | null
}): ColdStartImportStepState {
  const stage = input.pipelineStage ?? null
  const status = input.importStatus ?? null
  if (stage === 'import') {
    return 'active'
  }
  if (status === 'completed' && (stage === 'rules' || stage === 'ai' || stage === 'done')) {
    return 'done'
  }
  return 'hidden'
}
