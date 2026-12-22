/**
 * 条件 LLM 裁决 / 契合重排调用：主题 Top5 / 契合 Top12 + 2500ms 超时；错误/超时/schema → fail-open。
 * 配额经 hosted/complete 同桶；失败不扣（Worker peek-then-commit）。
 */

import {
  applyLlmAdjudicationToResult,
  applyLlmFitRerankToResult,
  attachAdjudicateFailOpen
} from '@/core/recall/adjudicate/apply-llm-adjudication'
import { buildLlmAdjudicateMessages } from '@/core/recall/adjudicate/build-llm-adjudicate-prompt'
import type { RecallRerankStatus } from '@/core/recall/adjudicate/llm-adjudicate-types'
import {
  collectAdjudicatePool,
  shouldTriggerLlmAdjudicate
} from '@/core/recall/adjudicate/should-trigger-llm-adjudicate'
import {
  parseAndValidateAdjudicationText,
  parseAndValidateFitRerankText
} from '@/core/recall/adjudicate/validate-adjudication'
import type { RecallResult } from '@/core/recall/recall-result'
import type { ClueFlowTrace } from '@/core/recall/understand/clue-flow-trace'
import { noopClueFlowTrace } from '@/core/recall/understand/clue-flow-trace'
import type { LlmChatCompleter } from '@/core/recall/understand/parse-recall-clue-with-llm'
import { HostedCompleteError } from '@/core/recall/understand/clue-llm-failure-kind'

/** 裁决硬超时（毫秒）；超时 fail-open。 */
export const LLM_ADJUDICATE_TIMEOUT_MS = 2500

/** 主题裁决候选上限。 */
export const LLM_ADJUDICATE_TOP_K = 5

/** 契合有序重排候选上限。 */
export const LLM_FIT_RERANK_TOP_K = 12

export type CompleteConditionalLlmAdjudicateInput = {
  result: RecallResult
  /** merge.effectiveRaw */
  query: string
  complete: LlmChatCompleter | null
  /** 浏览器在线；离线不触发。 */
  online: boolean
  /**
   * 豁免：omnibox / 行为偏好等由调用方置 true。
   * 纯约束邻域豁免：仅当无 fitContext 时生效（调用方在有 fit 时勿 skip）。
   */
  skip: boolean
  /** 合并后 fitContext；非空走契合模式并解除强档豁免。 */
  fitContext?: readonly string[]
  softAvoidContext?: readonly string[]
  objectTypes?: readonly string[]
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
  fitMode: boolean
  top1LexicalHits: number
  latencyMs: number | null
  degradeError: string | null
}

/**
 * 带 AbortSignal 的超时：到期 abort signal（真中止上游 fetch，Worker 不 commit），
 * 同时 race 拒约——避免 mock/慢完成忽略 signal 后仍写成成功。
 */
async function completeWithAbortTimeout(
  run: (signal: AbortSignal) => Promise<string>,
  timeoutMs: number
): Promise<string> {
  const abortController = new AbortController()
  const timer = setTimeout(() => {
    abortController.abort()
  }, timeoutMs)
  const abortRejected = new Promise<never>((_resolve, reject) => {
    const onAbort = (): void => {
      reject(
        new HostedCompleteError('timeout', 'llm_adjudicate_timeout', {
          probeCause: 'aborted'
        })
      )
    }
    if (abortController.signal.aborted) {
      onAbort()
      return
    }
    abortController.signal.addEventListener('abort', onAbort, { once: true })
  })
  try {
    return await Promise.race([run(abortController.signal), abortRejected])
  } catch (error) {
    if (abortController.signal.aborted) {
      if (error instanceof HostedCompleteError && error.probeCause === 'aborted') {
        throw error
      }
      throw new HostedCompleteError('timeout', 'llm_adjudicate_timeout', {
        probeCause: 'aborted'
      })
    }
    throw error
  } finally {
    clearTimeout(timer)
  }
}

/**
 * 条件触发 → hosted 裁决/契合重排 → 改写邻域；未触发 / 失败一律不挡主路径。
 */
export async function completeConditionalLlmAdjudicate(
  input: CompleteConditionalLlmAdjudicateInput
): Promise<{ result: RecallResult; meta: CompleteConditionalLlmAdjudicateMeta }> {
  const trace = input.trace ?? noopClueFlowTrace
  const fitContext = (input.fitContext ?? []).map(p => p.trim()).filter(Boolean)
  const baseMeta = {
    triggered: false,
    called: false,
    rerankStatus: 'llm_adjudicate_skipped' as RecallRerankStatus,
    triggerReason: null as string | null,
    fitMode: false,
    top1LexicalHits: 0,
    latencyMs: null as number | null,
    degradeError: null as string | null
  }

  // 有 fitContext 时解除约束邻域豁免（skip 仅挡 omnibox / 行为偏好等）
  const effectiveSkip = fitContext.length > 0 ? false : input.skip

  if (effectiveSkip || !input.online || !input.complete) {
    trace('info', 'LLM 裁决：跳过（豁免/离线/无 completer）', {
      skip: effectiveSkip,
      callerSkip: input.skip,
      fitContextCount: fitContext.length,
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
    query: input.query,
    fitContext
  })
  baseMeta.top1LexicalHits = decision.top1LexicalHits
  baseMeta.fitMode = decision.fitMode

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

  const topK = decision.fitMode ? LLM_FIT_RERANK_TOP_K : LLM_ADJUDICATE_TOP_K
  const pool = collectAdjudicatePool(input.result).slice(0, topK)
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
    ...(input.replyLanguage ? { replyLanguage: input.replyLanguage } : {}),
    ...(decision.fitMode
      ? {
          fitContext,
          softAvoidContext: input.softAvoidContext ?? [],
          objectTypes: input.objectTypes ?? []
        }
      : {})
  })

  const timeoutMs = input.timeoutMs ?? LLM_ADJUDICATE_TIMEOUT_MS
  const startedAt = Date.now()
  trace('info', 'LLM 裁决：开始调用', {
    triggerReason: decision.reason,
    fitMode: decision.fitMode,
    candidateCount: pool.length,
    top1LexicalHits: decision.top1LexicalHits,
    timeoutMs,
    queryPreview: input.query.slice(0, 80)
  })

  // 上方已守卫 !input.complete；闭包内再收窄供 TS
  const complete = input.complete
  try {
    const text = await completeWithAbortTimeout(
      signal => complete(built.messages, { taskKind: 'llm_adjudicate', signal }),
      timeoutMs
    )
    const latencyMs = Date.now() - startedAt

    if (decision.fitMode) {
      const validated = parseAndValidateFitRerankText(text, built.candidateIds)
      if (!validated.ok) {
        trace('warn', 'LLM 契合重排：schema 失败，fail-open', {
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
            fitMode: true,
            top1LexicalHits: decision.top1LexicalHits,
            latencyMs,
            degradeError: validated.error
          }
        }
      }

      const next = applyLlmFitRerankToResult(input.result, pool, validated.value)
      trace('info', 'LLM 契合重排：成功', {
        fitVerdict: validated.value.fitVerdict,
        outcome: next.outcome,
        kept: next.totalRankedCount,
        latencyMs
      })
      return {
        result: next,
        meta: {
          triggered: true,
          called: true,
          rerankStatus: 'llm_adjudicate_ok',
          triggerReason: decision.reason,
          fitMode: true,
          top1LexicalHits: decision.top1LexicalHits,
          latencyMs,
          degradeError: null
        }
      }
    }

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
          fitMode: false,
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
        fitMode: false,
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
      fitMode: decision.fitMode,
      latencyMs
    })
    return {
      result: attachAdjudicateFailOpen(input.result, status),
      meta: {
        triggered: true,
        called: true,
        rerankStatus: status,
        triggerReason: decision.reason,
        fitMode: decision.fitMode,
        top1LexicalHits: decision.top1LexicalHits,
        latencyMs,
        degradeError: detail
      }
    }
  }
}
