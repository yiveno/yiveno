/**
 * E1-03 分档映射：user-sim query type → 评测 stratum。
 */

import type { UserSimClueType } from '../user-sim/generate'
import type { RagMsStratum } from './constants'

export const STRATUM_MAPPING: Record<string, string> = {
  concrete: 'exact',
  paraphrase: 'semi-vague',
  temporal: 'semi-vague',
  vague: 'vague-associative',
  associative: 'vague-associative',
  negative: 'negative',
  false_memory: 'false-memory'
}

export function stratumFromQueryType(type: UserSimClueType): RagMsStratum {
  if (type === 'concrete') return 'exact'
  if (type === 'paraphrase' || type === 'temporal') return 'semi-vague'
  if (type === 'vague' || type === 'associative') return 'vague-associative'
  return 'negative'
}
