/**
 * Recall clue 字符上限（无 Zod）。
 * UI / 听写 / 契约层共用；与 messaging Zod `clue.max` 同值。
 */

/**
 * 单条 recall clue 最大字符数（契约 ∪ composer 物理上限）。
 * R9：须 **大于** 理解层 `MAX_RECALL_CLUE_LENGTH`（2000），否则超长粘贴在
 * composer/契约层就被夹到 ≤2000，理解层截断标志永远不亮。
 */
export const RECALL_CLUE_MAX_CHARS = 10_000
