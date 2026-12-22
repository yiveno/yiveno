/**
 * SANE synopsis 先选：洗牌 → hosted LLM → 引用校验 → abstain 门融合。
 * 超时 / 失败 → 静默回落 A0（不报错）；超时 abort 底层 fetch 以免继续扣配额。
 */

import {
  applySaneFusionToResult,
  attachSaneFusionMeta,
  rankedIdsFromRecallResult,
  resolveSaneCandidatePool
} from '@/core/recall/sane/apply-sane-fusion-to-result'
import {
  buildSaneSynopsisMessages,
  matchesToSaneCandidates,
  shuffleSaneCandidates
} from '@/core/recall/sane/build-sane-synopsis'
import { parseSaneSelection } from '@/core/recall/sane/parse-sane-selection'
import {
  recordSaneFusionCircuitFailure,
  recordSaneFusionCircuitSuccess
} from '@/core/recall/sane/sane-fusion-circuit-breaker'
import { SANE_FUSION_TIMEOUT_MS, bucketSaneLatencyMs } from '@/core/recall/sane/sane-latency-bucket'
import { shouldTriggerSane } from '@/core/recall/sane/should-trigger-sane'
import type { SaneFusionMeta, SaneKeywordLeaderSignal } from '@/core/recall/sane/sane-types'
import type { RecallMatch, RecallResult } from '@/core/recall/recall-result'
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
  /** 双池 RRF ≤50 邻域（缺省从 a0Result 抽） */
  candidatePool?: readonly RecallMatch[]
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
  /** shouldTriggerSane.reason（触发或未触发均填；不记 clue） */
  triggerReason: string | null
  /** A1 解析选出的 id 数；未调用先选则为 null */
  a1SelectedCount: number | null
}

/** 稳定 fallbackReason；禁止把 error.message 原文写入埋点。 */
export function resolveSaneFallbackReason(error: unknown): string {
  if (error instanceof HostedCompleteError) {
    // 主动截断：探针/埋点走 aborted，与真 timeout 分计
    if (error.probeCause === 'aborted') {
      return 'aborted'
    }
    return error.kind
  }
  if (error instanceof DOMException && error.name === 'AbortError') {
    return 'aborted'
  }
  if (error instanceof DOMException && error.name === 'TimeoutError') {
    return 'timeout'
  }
  if (error instanceof Error) {
    if (error.name === 'AbortError' || /aborted/i.test(error.message)) {
      return 'aborted'
    }
    if (/timeout|TimeoutError/i.test(error.name) || /timeout/i.test(error.message)) {
      return 'timeout'
    }
    return 'error'
  }
  return 'unknown'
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
  const protectedFlag = Boolean(input.keywordLeader.protected)
  const decision = shouldTriggerSane({
    result: input.a0Result,
    online: input.online,
    hasCompleter: Boolean(input.complete),
    skip: input.skip,
    keywordLeaderProtected: protectedFlag
  })

  if (!decision.trigger) {
    const status: SaneFusionMeta['status'] =
      decision.reason === 'offline' ||
      decision.reason === 'no_completer' ||
      decision.reason === 'circuit_open'
        ? 'fallback'
        : 'skipped'
    const meta: CompleteSaneFusionMeta = {
      triggered: false,
      called: false,
      status,
      mode: 'a0_only',
      abstain: false,
      keywordLeaderProtected: protectedFlag,
      latencyMs: null,
      latencyBucket: null,
      fallbackReason: decision.reason,
      triggerReason: decision.reason,
      a1SelectedCount: null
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
    fallbackReason: null,
    triggerReason: decision.reason,
    a1SelectedCount: null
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
    fallbackReason: null,
    triggerReason: 'fill_started',
    a1SelectedCount: null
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

  const pool = resolveSaneCandidatePool(input.a0Result, input.candidatePool)
  if (pool.length === 0) {
    // 空池：不误标 abstain；no_match 可挂过 pending，此处诚实回落 A0
    trace('info', 'SANE：空候选池，回落 A0（不标 abstain）', {
      outcome: input.a0Result.outcome,
      emptyKind: input.a0Result.emptyKind ?? null
    })
    return {
      result: attachSaneFusionMeta(input.a0Result, {
        status: 'fallback',
        mode: 'a0_only',
        keywordLeaderProtected: protectedFlag,
        fallbackReason: 'empty_pool'
      }),
      meta: { ...baseMeta, fallbackReason: 'empty_pool' }
    }
  }

  const shuffled = shuffleSaneCandidates(
    matchesToSaneCandidates(pool),
    input.shuffleRng ?? Math.random
  )
  const built = buildSaneSynopsisMessages(input.query, shuffled)
  const startedAt = Date.now()
  const abortController = new AbortController()
  let timeoutTimer: ReturnType<typeof setTimeout> | null = setTimeout(() => {
    abortController.abort()
  }, timeoutMs)

  try {
    trace('info', 'SANE：synopsis 先选开始', {
      candidateCount: shuffled.length,
      keywordLeaderProtected: protectedFlag,
      timeoutMs
    })
    // abort 中止底层 fetch；同时 race 拒绝，避免 mock/慢完成在超时后仍写成 applied
    const text = await new Promise<string>((resolve, reject) => {
      const onAbort = (): void => {
        // 主动截断：探针 aborted 预期族（非 timeout 失败率）
        reject(new HostedCompleteError('timeout', 'sane_fusion_aborted', { probeCause: 'aborted' }))
      }
      if (abortController.signal.aborted) {
        onAbort()
        return
      }
      abortController.signal.addEventListener('abort', onAbort, { once: true })
      void complete(built.messages, {
        taskKind: 'sane_synopsis',
        signal: abortController.signal
      }).then(
        value => {
          abortController.signal.removeEventListener('abort', onAbort)
          if (abortController.signal.aborted) {
            onAbort()
            return
          }
          resolve(value)
        },
        error => {
          abortController.signal.removeEventListener('abort', onAbort)
          reject(error)
        }
      )
    })
    if (timeoutTimer !== null) {
      clearTimeout(timeoutTimer)
      timeoutTimer = null
    }
    const latencyMs = Date.now() - startedAt
    const latencyBucket = bucketSaneLatencyMs(latencyMs)
    const parsed = parseSaneSelection(text, {
      idMap: built.idMap,
      candidateIdSet: new Set(built.candidateIds)
    })

    if (!parsed.ok && !parsed.abstain) {
      recordSaneFusionCircuitFailure()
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
          fallbackReason: parsed.parseError ?? 'parse_failed',
          a1SelectedCount: 0
        }
      }
    }

    const a1SelectedCount = parsed.selectedIds.length
    const applied = applySaneFusionToResult({
      a0Result: input.a0Result,
      a1SelectedIds: parsed.selectedIds,
      abstain: parsed.abstain,
      keywordLeaderProtected: protectedFlag,
      candidatePool: pool,
      meta: { status: 'applied', latencyMs, latencyBucket }
    })

    // 不变量：非 abstain_empty 时 top1 仍为 A0 top1（若 A0 有）
    const a0Top1 = rankedIdsFromRecallResult(input.a0Result)[0]
    const fusedTop1 = rankedIdsFromRecallResult(applied)[0]
    if (applied.saneFusion?.mode === 'fuse' && a0Top1 && fusedTop1 && a0Top1 !== fusedTop1) {
      recordSaneFusionCircuitFailure()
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
          fallbackReason: 'top1_invariant',
          a1SelectedCount
        }
      }
    }

    recordSaneFusionCircuitSuccess()
    trace('info', 'SANE：融合完成', {
      mode: applied.saneFusion?.mode ?? null,
      abstain: parsed.abstain,
      latencyMs,
      rankedCount: applied.totalRankedCount,
      a1SelectedCount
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
        fallbackReason: null,
        triggerReason: 'fill_started',
        a1SelectedCount
      }
    }
  } catch (error) {
    if (timeoutTimer !== null) {
      clearTimeout(timeoutTimer)
      timeoutTimer = null
    }
    abortController.abort()
    const latencyMs = Date.now() - startedAt
    const latencyBucket = bucketSaneLatencyMs(latencyMs)
    const reason = resolveSaneFallbackReason(error)
    recordSaneFusionCircuitFailure()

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
        fallbackReason: reason,
        a1SelectedCount: null
      }
    }
  } finally {
    if (timeoutTimer !== null) {
      clearTimeout(timeoutTimer)
    }
  }
}
