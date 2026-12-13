/**
 * 语义类型锚（typeAnchor）：硬门与理解回声共用的解析侧派生。
 * 与 MemoryItem.type（资产 kind）分计；与 objectTypes 同源闭集。
 *
 * 条目证据匹配见 {@link memoryItemMatchesObjectType}（orchestrate-keyword-recall）。
 */

import type { ParsedRecallClue, RecallObjectType } from '@/core/recall/parse-recall-clue-types'

/**
 * 从 objectTypes 取主类型锚（保序首项）。
 * 无类型槽 → undefined（主路径行为不变）。
 */
export function resolveTypeAnchor(
  objectTypes: readonly RecallObjectType[] | undefined
): RecallObjectType | undefined {
  if (!objectTypes || objectTypes.length === 0) {
    return undefined
  }
  return objectTypes[0]
}

/**
 * 给 parsed 挂 typeAnchor（已有则保留；否则从 objectTypes 派生）。
 */
export function withTypeAnchor(parsed: ParsedRecallClue): ParsedRecallClue {
  if (parsed.typeAnchor) {
    return parsed
  }
  const typeAnchor = resolveTypeAnchor(parsed.objectTypes)
  if (!typeAnchor) {
    return parsed
  }
  return { ...parsed, typeAnchor }
}
