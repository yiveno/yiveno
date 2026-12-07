/**
 * E3 留出集身份与跑次元数据（eval-only；不触网）。
 */

import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

import { RAG_MS_FROZEN_DIR, type RagMsStratum } from './constants'
import { stableStringify } from './hash-util'
import type { FrozenClue } from './types'

/** 与冻结写入同口径：stableStringify(clues)+换行 → sha256。 */
export function holdoutContentSha256(clues: readonly FrozenClue[]): string {
  return createHash('sha256')
    .update(`${stableStringify(clues)}\n`, 'utf8')
    .digest('hex')
}

export const HOLDOUT_EXPECTED = {
  n: 404,
  contentSha256: '06d78574bd4bb7527ee2f65c883524a0d42a8bbe9f3f9a29859ead2f6f0fe675',
  stratumCounts: {
    exact: 63,
    'semi-vague': 103,
    'vague-associative': 108,
    'false-memory': 78,
    negative: 52
  } as Record<RagMsStratum, number>
} as const

export function countHoldoutStrata(clues: readonly FrozenClue[]): Record<RagMsStratum, number> {
  const out: Record<RagMsStratum, number> = {
    exact: 0,
    'semi-vague': 0,
    'vague-associative': 0,
    'false-memory': 0,
    negative: 0
  }
  for (const c of clues) {
    out[c.stratum] += 1
  }
  return out
}

export function loadFrozenHoldoutClues(): FrozenClue[] {
  return JSON.parse(
    readFileSync(resolve(RAG_MS_FROZEN_DIR, 'clues-holdout.json'), 'utf8')
  ) as FrozenClue[]
}

/** 跑次报告元字段：dev/validation 保持 holdoutNotRun=true；holdout 必须 false。 */
export function buildClueRunSplitMeta(split: 'dev' | 'holdout' | 'validation'): {
  split: 'dev' | 'holdout' | 'validation'
  holdoutNotRun: boolean
  kind:
    'rag-memorysim-e2-dev' | 'rag-memorysim-e3-holdout' | 'rag-memorysim-validation-2026-12-07-v2'
} {
  if (split === 'holdout') {
    return {
      split: 'holdout',
      holdoutNotRun: false,
      kind: 'rag-memorysim-e3-holdout'
    }
  }
  if (split === 'validation') {
    return {
      split: 'validation',
      holdoutNotRun: true,
      kind: 'rag-memorysim-validation-2026-12-07-v2'
    }
  }
  return {
    split: 'dev',
    holdoutNotRun: true,
    kind: 'rag-memorysim-e2-dev'
  }
}
