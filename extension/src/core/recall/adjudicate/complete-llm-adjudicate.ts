/**
 * 条件 LLM 裁决调用：Top5 + 2500ms 超时；错误/超时/schema → fail-open。
 * 配额经 hosted/complete 同桶；失败不扣（Worker peek-then-commit）。
 */

import {
  applyLlmAdjudicationToResult,
  attachAdjudicateFailOpen
} from '@/core/recall/adjudicate/apply-llm-adjudication'
import { buildLlmAdjudicateMessages } from '@/core/recall/adjudicate/build-llm-adjudicate-prompt'
import type { RecallRerankStatus } from '@/core/recall/adjudicate/llm-adjudicate-types'
import {
  collectAdjudicatePool,
  shouldTriggerLlmAdjudicate
} from '@/core/recall/adjudicate/should-trigger-llm-adjudicate'
import { parseAndValidateAdjudicationText } from '@/core/recall/adjudicate/validate-adjudication'
import type { RecallResult } from '@/core/recall/recall-result'
import type { ClueFlowTrace } from '@/core/recall/understand/clue-flow-trace'
import { noopClueFlowTrace } from '@/core/recall/understand/clue-flow-trace'
import type { LlmChatCompleter } from '@/core/recall/understand/parse-recall-clue-with-llm'
import { HostedCompleteError } from '@/core/recall/understand/clue-llm-failure-kind'

/** 裁决硬超时（毫秒）；超时 fail-open。 */
export const LLM_ADJUDICATE_TIMEOUT_MS = 2500

/** 送入裁决的候选上限。 */
export const LLM_ADJUDICATE_TOP_K = 5

export type CompleteConditionalLlmAdjudicateInput = {
  result: RecallResult
  /** merge.effectiveRaw */
  query: string
  complete: LlmChatCompleter | null
  /** 浏览器在线；离线不触发。 */
  online: boolean
  /** 豁免：omnibox / 纯约束 / 行为偏好等由调用方置 true。 */
  skip: boolean
  trace?: ClueFlowTrace
  /** 测试可注入固定 nonce。 */
  untrustedDataNonce?: string
  /** 测试可覆盖超时。 */
  timeoutMs?: number
  /** 目标回复语言（reason 跟决策语言） */
  replyLanguage?: 'en' | 'zh'
}

export type CompleteConditionalLlmAdjudicateMeta = {
  triggered: boolean
  called: boolean
  rerankStatus: RecallRerankStatus
  triggerReason: string | null
  top1LexicalHits: number
  latencyMs: number | null
  degradeError: string | null
}

function withTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new HostedCompleteError('timeout', 'llm_adjudicate_timeout'))
    }, timeoutMs)
    promise.then(
      value => {
        clearTimeout(timer)
        resolve(value)
      },
      error => {
        clearTimeout(timer)
        reject(error)
      }
    )
  })
}

/**
 * 条件触发 → hosted 裁决 → 改写邻域；未触发 / 失败一律不挡主路径。
 */
export async function completeConditionalLlmAdjudicate(
  input: CompleteConditionalLlmAdjudicateInput
): Promise<{ result: RecallResult; meta: CompleteConditionalLlmAdjudicateMeta }> {
  const trace = input.trace ?? noopClueFlowTrace
  const baseMeta = {
    triggered: false,
    called: false,
    rerankStatus: 'llm_adjudicate_skipped' as RecallRerankStatus,
    triggerReason: null as string | null,
    top1LexicalHits: 0,
    latencyMs: null as number | null,
    degradeError: null as string | null
  }

  if (input.skip || !input.online || !input.complete) {
    trace('info', 'LLM 裁决：跳过（豁免/离线/无 completer）', {
      skip: input.skip,
      online: input.online,
      hasComplete: Boolean(input.complete)
    })
    return {
      result: { ...input.result, rerankStatus: 'llm_adjudicate_skipped' },
      meta: baseMeta
    }
  }

  const decision = shouldTriggerLlmAdjudicate({
    result: input.result,
    query: input.query
  })
  baseMeta.top1LexicalHits = decision.top1LexicalHits

  if (!decision.trigger) {
    trace('info', 'LLM 裁决：强档或不满足触发，跳过', {
      outcome: input.result.outcome,
      top1LexicalHits: decision.top1LexicalHits,
      zeroCandidates: decision.zeroCandidates
    })
    return {
      result: { ...input.result, rerankStatus: 'llm_adjudicate_skipped' },
      meta: baseMeta
    }
  }

  const pool = collectAdjudicatePool(input.result).slice(0, LLM_ADJUDICATE_TOP_K)
  if (pool.length === 0) {
    return {
      result: { ...input.result, rerankStatus: 'llm_adjudicate_skipped' },
      meta: baseMeta
    }
  }

  const built = buildLlmAdjudicateMessages({
    clue: input.query,
    candidates: pool,
    ...(input.untrustedDataNonce !== undefined
      ? { untrustedDataNonce: input.untrustedDataNonce }
      : {}),
    ...(input.replyLanguage ? { replyLanguage: input.replyLanguage } : {})
  })

  const timeoutMs = input.timeoutMs ?? LLM_ADJUDICATE_TIMEOUT_MS
  const startedAt = Date.now()
  trace('info', 'LLM 裁决：开始调用', {
    triggerReason: decision.reason,
    candidateCount: pool.length,
    top1LexicalHits: decision.top1LexicalHits,
    timeoutMs,
    queryPreview: input.query.slice(0, 80)
  })

  try {
    const text = await withTimeout(
      input.complete(built.messages, { taskKind: 'llm_adjudicate' }),
      timeoutMs
    )
    const latencyMs = Date.now() - startedAt
    const validated = parseAndValidateAdjudicationText(text, built.candidateIds)
    if (!validated.ok) {
      trace('warn', 'LLM 裁决：schema 失败，fail-open', {
        error: validated.error,
        latencyMs
      })
      return {
        result: attachAdjudicateFailOpen(input.result, 'llm_adjudicate_degraded'),
        meta: {
          triggered: true,
          called: true,
          rerankStatus: 'llm_adjudicate_degraded',
          triggerReason: decision.reason,
          top1LexicalHits: decision.top1LexicalHits,
          latencyMs,
          degradeError: validated.error
        }
      }
    }

    const next = applyLlmAdjudicationToResult(input.result, pool, validated.value)
    trace('info', 'LLM 裁决：成功', {
      verdict: validated.value.verdict,
      outcome: next.outcome,
      emptyKind: next.emptyKind ?? null,
      kept: next.totalRankedCount,
      latencyMs,
      verdictConsistent: validated.value.verdictConsistent
    })
    return {
      result: next,
      meta: {
        triggered: true,
        called: true,
        rerankStatus: 'llm_adjudicate_ok',
        triggerReason: decision.reason,
        top1LexicalHits: decision.top1LexicalHits,
        latencyMs,
        degradeError: null
      }
    }
  } catch (error) {
    const latencyMs = Date.now() - startedAt
    const isTimeout =
      error instanceof HostedCompleteError
        ? error.kind === 'timeout'
        : error instanceof Error &&
          (error.name === 'TimeoutError' || /timeout/i.test(error.message))
    const status = isTimeout ? 'llm_adjudicate_timeout' : 'llm_adjudicate_degraded'
    const detail = error instanceof Error ? error.message : String(error)
    trace('warn', 'LLM 裁决：调用失败，fail-open', {
      status,
      detail,
      latencyMs
    })
    return {
      result: attachAdjudicateFailOpen(input.result, status),
      meta: {
        triggered: true,
        called: true,
        rerankStatus: status,
        triggerReason: decision.reason,
        top1LexicalHits: decision.top1LexicalHits,
        latencyMs,
        degradeError: detail
      }
    }
  }
}
