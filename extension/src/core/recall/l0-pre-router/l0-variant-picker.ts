/**
 * L0 canned 变体选取：会话内计数取模，确定性、无随机源。
 * 变体数 ≥ 2 时相邻选取永不重复。
 */

/** 按会话内序号取模选变体（可测）。 */
export function pickL0CannedVariant<T>(variants: readonly T[], turnIndex: number): T {
  if (variants.length === 0) {
    throw new Error('L0 canned variants must be non-empty')
  }
  const index = ((turnIndex % variants.length) + variants.length) % variants.length
  return variants[index]!
}

/** 模块级会话计数（按 kind）；单测可复位。 */
const variantCounters: Record<string, number> = {
  greeting: 0,
  action: 0
}

/** 取下一序号并自增（同类连续调用不重复相邻变体）。 */
export function nextL0VariantTurnIndex(kind: 'greeting' | 'action'): number {
  const current = variantCounters[kind] ?? 0
  variantCounters[kind] = current + 1
  return current
}

/** 单测复位变体计数。 */
export function resetL0VariantCountersForTests(): void {
  variantCounters.greeting = 0
  variantCounters.action = 0
}
