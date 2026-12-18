/**
 * SANE synopsis 先选：洗牌 → hosted LLM → 引用校验 → abstain 门融合。
 * 超时 / 失败 → 静默回落 A0（不报错）。
 */

import {
  applySaneFusionToResult,
  attachSaneFusionMeta,
  collectSanePool,
  rankedIdsFromRecallResult
} from '@/core/recall/sane/apply-sane-fusion-to-result'
import {
  buildSaneSynopsisMessages,
  matchesToSaneCandidates,
  shuffleSaneCandidates
} from '@/core/recall/sane/build-sane-synopsis'
import { parseSaneSelection } from '@/core/recall/sane/parse-sane-selection'
import { SANE_FUSION_TIMEOUT_MS, bucketSaneLatencyMs } from '@/core/recall/sane/sane-latency-bucket'
import { shouldTriggerSane } from '@/core/recall/sane/should-trigger-sane'
import type { SaneFusionMeta, SaneKeywordLeaderSignal } from '@/core/recall/sane/sane-types'
import type { RecallResult } from '@/core/recall/recall-result'
import type { ClueFlowTrace } from '@/core/recall/understand/clue-flow-trace'
import { noopClueFlowTrace } from '@/core/recall/understand/clue-flow-trace'
import type { LlmChatCompleter } from '@/core/recall/understand/parse-recall-clue-with-llm'
import { HostedCompleteError } from '@/core/recall/understand/clue-llm-failure-kind'

export type CompleteSaneFusionInput = {
  a0Result: RecallResult
  /** merge.effectiveRaw 或本轮 clue */
  query: string
  complete: LlmChatCompleter | null
  online: boolean
  skip: boolean
  keywordLeader: SaneKeywordLeaderSignal
  trace?: ClueFlowTrace
  timeoutMs?: number
  /** 测试可注入洗牌 rng */
  shuffleRng?: () => number
}

export type CompleteSaneFusionMeta = {
  triggered: boolean
  called: boolean
  status: SaneFusionMeta['status']
  mode: SaneFusionMeta['mode'] | null
  abstain: boolean
  keywordLeaderProtected: boolean
  latencyMs: number | null
  latencyBucket: SaneFusionMeta['latencyBucket'] | null
  fallbackReason: string | null
}

function withTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new HostedCompleteError('timeout', 'sane_fusion_timeout'))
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
 * 同步判定 + 可选异步 LLM。返回最终结果与元数据。
 * 调用方若要 A0 先渲染：先用 `prepareSanePendingResult`，再 `await runSaneFusionFill`。
 */
export async function completeSaneFusion(
  input: CompleteSaneFusionInput
): Promise<{ result: RecallResult; meta: CompleteSaneFusionMeta }> {
  const prepared = prepareSanePendingResult(input)
  if (!prepared.shouldRun) {
    return { result: prepared.result, meta: prepared.meta }
  }
  return runSaneFusionFill({
    ...input,
    a0Result: prepared.result
  })
}

/** A0 交付前：挂 pending 或 skipped/fallback 元数据。 */
export function prepareSanePendingResult(input: CompleteSaneFusionInput): {
  shouldRun: boolean
  result: RecallResult
  meta: CompleteSaneFusionMeta
} {
  const decision = shouldTriggerSane({
    result: input.a0Result,
    online: input.online,
    hasCompleter: Boolean(input.complete),
    skip: input.skip
  })
  const protectedFlag = Boolean(input.keywordLeader.protected)

  if (!decision.trigger) {
    const status: SaneFusionMeta['status'] =
      decision.reason === 'offline' || decision.reason === 'no_completer' ? 'fallback' : 'skipped'
    const meta: CompleteSaneFusionMeta = {
      triggered: false,
      called: false,
      status,
      mode: 'a0_only',
      abstain: false,
      keywordLeaderProtected: protectedFlag,
      latencyMs: null,
      latencyBucket: null,
      fallbackReason: decision.reason
    }
    return {
      shouldRun: false,
      result: attachSaneFusionMeta(input.a0Result, {
        status,
        mode: 'a0_only',
        keywordLeaderProtected: protectedFlag,
        ...(decision.reason ? { fallbackReason: decision.reason } : {})
      }),
      meta
    }
  }

  const meta: CompleteSaneFusionMeta = {
    triggered: true,
    called: false,
    status: 'pending',
    mode: null,
    abstain: false,
    keywordLeaderProtected: protectedFlag,
    latencyMs: null,
    latencyBucket: null,
    fallbackReason: null
  }
  return {
    shouldRun: true,
    result: attachSaneFusionMeta(input.a0Result, {
      status: 'pending',
      keywordLeaderProtected: protectedFlag
    }),
    meta
  }
}

/** 执行 A1 选 + 融合；失败/超时静默回落 A0。 */
export async function runSaneFusionFill(
  input: CompleteSaneFusionInput
): Promise<{ result: RecallResult; meta: CompleteSaneFusionMeta }> {
  const trace = input.trace ?? noopClueFlowTrace
  const timeoutMs = input.timeoutMs ?? SANE_FUSION_TIMEOUT_MS
  const protectedFlag = Boolean(input.keywordLeader.protected)
  const complete = input.complete

  const baseMeta: CompleteSaneFusionMeta = {
    triggered: true,
    called: false,
    status: 'fallback',
    mode: 'a0_only',
    abstain: false,
    keywordLeaderProtected: protectedFlag,
    latencyMs: null,
    latencyBucket: null,
    fallbackReason: null
  }

  if (!complete) {
    return {
      result: attachSaneFusionMeta(input.a0Result, {
        status: 'fallback',
        mode: 'a0_only',
        keywordLeaderProtected: protectedFlag,
        fallbackReason: 'no_completer'
      }),
      meta: { ...baseMeta, fallbackReason: 'no_completer' }
    }
  }

  const pool = collectSanePool(input.a0Result)
  if (pool.length === 0) {
    // 空池仍触发：等价 abstain；走门
    const emptyApplied = applySaneFusionToResult({
      a0Result: input.a0Result,
      a1SelectedIds: [],
      abstain: true,
      keywordLeaderProtected: protectedFlag,
      meta: { status: 'applied', latencyMs: 0, latencyBucket: bucketSaneLatencyMs(0) }
    })
    return {
      result: emptyApplied,
      meta: {
        ...baseMeta,
        called: false,
        status: 'applied',
        mode: emptyApplied.saneFusion?.mode ?? 'abstain_empty',
        abstain: true,
        latencyMs: 0,
        latencyBucket: bucketSaneLatencyMs(0)
      }
    }
  }

  const shuffled = shuffleSaneCandidates(
    matchesToSaneCandidates(pool),
    input.shuffleRng ?? Math.random
  )
  const built = buildSaneSynopsisMessages(input.query, shuffled)
  const startedAt = Date.now()

  try {
    trace('info', 'SANE：synopsis 先选开始', {
      candidateCount: shuffled.length,
      keywordLeaderProtected: protectedFlag,
      timeoutMs
    })
    const text = await withTimeout(
      complete(built.messages, { taskKind: 'sane_synopsis' }),
      timeoutMs
    )
    const latencyMs = Date.now() - startedAt
    const latencyBucket = bucketSaneLatencyMs(latencyMs)
    const parsed = parseSaneSelection(text, {
      idMap: built.idMap,
      candidateIdSet: new Set(built.candidateIds)
    })

    if (!parsed.ok && !parsed.abstain) {
      trace('warn', 'SANE：解析失败，回落 A0', {
        parseError: parsed.parseError ?? null,
        latencyMs
      })
      return {
        result: attachSaneFusionMeta(input.a0Result, {
          status: 'fallback',
          mode: 'a0_only',
          keywordLeaderProtected: protectedFlag,
          latencyMs,
          latencyBucket,
          fallbackReason: parsed.parseError ?? 'parse_failed'
        }),
        meta: {
          ...baseMeta,
          called: true,
          latencyMs,
          latencyBucket,
          fallbackReason: parsed.parseError ?? 'parse_failed'
        }
      }
    }

    const applied = applySaneFusionToResult({
      a0Result: input.a0Result,
      a1SelectedIds: parsed.selectedIds,
      abstain: parsed.abstain,
      keywordLeaderProtected: protectedFlag,
      meta: { status: 'applied', latencyMs, latencyBucket }
    })

    // 不变量：非 abstain_empty 时 top1 仍为 A0 top1（若 A0 有）
    const a0Top1 = rankedIdsFromRecallResult(input.a0Result)[0]
    const fusedTop1 = rankedIdsFromRecallResult(applied)[0]
    if (applied.saneFusion?.mode === 'fuse' && a0Top1 && fusedTop1 && a0Top1 !== fusedTop1) {
      trace('error', 'SANE：融合破坏 top1 不变量，强制回落 A0', {
        a0Top1,
        fusedTop1
      })
      return {
        result: attachSaneFusionMeta(input.a0Result, {
          status: 'fallback',
          mode: 'a0_only',
          keywordLeaderProtected: protectedFlag,
          latencyMs,
          latencyBucket,
          fallbackReason: 'top1_invariant'
        }),
        meta: {
          ...baseMeta,
          called: true,
          latencyMs,
          latencyBucket,
          fallbackReason: 'top1_invariant'
        }
      }
    }

    trace('info', 'SANE：融合完成', {
      mode: applied.saneFusion?.mode ?? null,
      abstain: parsed.abstain,
      latencyMs,
      rankedCount: applied.totalRankedCount
    })

    return {
      result: applied,
      meta: {
        triggered: true,
        called: true,
        status: 'applied',
        mode: applied.saneFusion?.mode ?? 'fuse',
        abstain: parsed.abstain,
        keywordLeaderProtected: protectedFlag,
        latencyMs,
        latencyBucket,
        fallbackReason: null
      }
    }
  } catch (error) {
    const latencyMs = Date.now() - startedAt
    const latencyBucket = bucketSaneLatencyMs(latencyMs)
    const isTimeout =
      error instanceof HostedCompleteError
        ? error.kind === 'timeout'
        : error instanceof Error && /timeout|AbortError/i.test(error.message)
    const reason = isTimeout
      ? 'timeout'
      : error instanceof HostedCompleteError
        ? error.kind
        : error instanceof Error
          ? error.message
          : 'unknown'

    trace('info', 'SANE：失败/超时，静默回落 A0', {
      reason,
      latencyMs
    })

    return {
      result: attachSaneFusionMeta(input.a0Result, {
        status: 'fallback',
        mode: 'a0_only',
        keywordLeaderProtected: protectedFlag,
        latencyMs,
        latencyBucket,
        fallbackReason: reason
      }),
      meta: {
        ...baseMeta,
        called: true,
        latencyMs,
        latencyBucket,
        fallbackReason: reason
      }
    }
  }
}
