/**
 * SW 摄入：写滚动窗 → 触发则经白名单双 sink（首报立即 flush）。
 * 注意：本函数外层不得持有 metric-probe scope，否则 handleProbeSampleIngest 会自抑。
 * 并发：串行锁，避免读-改-写丢样本。
 */

import { classifyExpectedFailureFamily } from '@/infrastructure/debug/link-failure-rate/expected-cause'
import { recordLinkOutcome } from '@/infrastructure/debug/link-failure-rate/rolling-window'
import {
  readLinkFailureRateState,
  writeLinkFailureRateState
} from '@/infrastructure/debug/link-failure-rate/storage'
import type { LinkFailureRateLinkName } from '@/infrastructure/debug/link-failure-rate/types'
import { getProbeBuildId } from '@/infrastructure/debug/metric-probe/build-id'
import { handleProbeSampleIngest } from '@/infrastructure/debug/metric-probe/ingest'
import { isMetricProbeInternalScope } from '@/infrastructure/debug/metric-probe/reentrancy'
import type { ProbeRawSample } from '@/infrastructure/debug/metric-probe/types'
import type { LinkFailureRateHookInput } from '@/infrastructure/dev-hooks/link-failure-rate-hook'

/** 串行链：并发 outcome 排队，禁止 RMW 丢样本 */
let outcomeChain: Promise<void> = Promise.resolve()

/**
 * 记录一次链路结果；触发失败率阈值时发 P1 样本（立即 flush）。
 */
export async function handleLinkFailureRateOutcome(input: LinkFailureRateHookInput): Promise<void> {
  const run = (): Promise<void> => handleLinkFailureRateOutcomeUnlocked(input)
  const next = outcomeChain.then(run, run)
  outcomeChain = next.then(
    () => undefined,
    () => undefined
  )
  return next
}

async function handleLinkFailureRateOutcomeUnlocked(
  input: LinkFailureRateHookInput
): Promise<void> {
  if (!import.meta.env.DEV) {
    return
  }
  if (isMetricProbeInternalScope()) {
    return
  }

  const buildId = getProbeBuildId()
  const prevRoot = await readLinkFailureRateState()
  const link = input.link as LinkFailureRateLinkName

  let counted = true
  let excludedFamily: ReturnType<typeof classifyExpectedFailureFamily> | undefined
  let cause: string | null = null

  if (!input.ok) {
    cause = input.cause?.trim() || 'unknown'
    excludedFamily = classifyExpectedFailureFamily({
      cause,
      ...(input.httpStatus != null ? { httpStatus: input.httpStatus } : {}),
      ...(input.online != null ? { online: input.online } : {}),
      ...(input.host != null ? { host: input.host } : {})
    })
    if (excludedFamily) {
      counted = false
    }
  }

  const prevLink = prevRoot.links[link]
  const result = recordLinkOutcome(prevLink, buildId, {
    counted,
    ok: input.ok,
    cause,
    ...(input.httpStatus != null ? { httpStatus: input.httpStatus } : {}),
    ...(excludedFamily ? { excludedFamily } : {})
  })

  const nextRoot = {
    ...prevRoot,
    links: {
      ...prevRoot.links,
      [link]: result.state
    }
  }
  await writeLinkFailureRateState(nextRoot)

  if (!result.shouldEmit || !result.trigger) {
    return
  }

  const t = result.trigger
  const sample: ProbeRawSample = {
    probeId: 'link-failure-rate',
    value: t.failureRate,
    linkName: link,
    cause: t.dominantCause ?? cause ?? 'unknown',
    sampleCount: t.sampleCount,
    failureCount: t.failureCount,
    consecutiveFailures: t.consecutiveFailures,
    recordedAt: Date.now(),
    ...(input.httpStatus != null ? { httpStatus: input.httpStatus } : {}),
    ...(input.upstreamStatus != null ? { upstreamStatus: input.upstreamStatus } : {}),
    ...(input.errorCode != null ? { errorCode: input.errorCode } : {})
  }

  await handleProbeSampleIngest(sample, { forceImmediateFlush: true })
}
