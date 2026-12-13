/**
 * L0 误杀护栏：带检索意图的混合句一律放行 L1。
 * 例：「你是什么大模型顺便找我昨天存的 AI 文章」「找你好那篇文章」「导出功能那篇摘录」。
 */

/** 中英检索意图锚（高精度；不确定不拦）。 */
const RECALL_INTENT_ANCHORS: readonly RegExp[] = [
  /找(?:一?下|找)?/,
  /那篇|那条|那个|摘录|书签|存过|保存过|收藏过/,
  /\bfind\b/i,
  /\b(?:article|bookmark|excerpt|saved|look\s+up|look\s+for)\b/i,
  /昨天|上周|前天|最近存/,
  /\byesterday\b|\blast\s+week\b|\brecently\s+saved\b/i
]

/** 线索是否带检索意图（有则 L0 寒暄/身份/操作不得拦截）。 */
export function clueHasRecallIntent(rawClue: string): boolean {
  const clue = rawClue.trim()
  if (!clue) {
    return false
  }
  return RECALL_INTENT_ANCHORS.some(pattern => pattern.test(clue))
}
