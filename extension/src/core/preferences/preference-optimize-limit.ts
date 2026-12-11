/**
 * 优化表达输入上限与 maxTokens 缩放（与 Worker ai-preference-optimize 对齐）。
 * 独立模块，避免与 user-preference 记录 schema 纠缠。
 */

/**
 * 可送改写的输入上限（字符）。
 * 低于 canonical 20000：hosted completion 硬顶约 1024 token；
 * 超限须在触发前诚实提示，禁止调用后 schema 失败。
 */
export const PREFERENCE_OPTIMIZE_TEXT_MAX = 3500 as const

/**
 * 按输入长度缩放 optimize maxTokens（落在 [400, 1024]）。
 * 与 Worker `nlu` 任务硬顶对齐；长文靠 PREFERENCE_OPTIMIZE_TEXT_MAX 前置门禁。
 */
export function resolvePreferenceOptimizeMaxTokens(inputLength: number): number {
  const length = Number.isFinite(inputLength) ? Math.max(0, Math.floor(inputLength)) : 0
  return Math.min(1024, Math.max(400, Math.ceil(length / 3) + 200))
}
