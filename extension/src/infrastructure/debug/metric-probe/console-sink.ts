/**
 * 双 sink · console：保持 cls-probe 既有降噪文案口径；error/warn 指纹短行（无 message 原文）。
 */

import { formatClsProbeWarnLine } from '@/infrastructure/debug/cls-probe/cls-probe-format'
import type { ProbeAggregateEvent } from '@/infrastructure/debug/metric-probe/types'

/** 将聚合事件落到 console.warn（cls 口径 + overflow 短行） */
export function emitProbeAggregateToConsole(event: ProbeAggregateEvent): void {
  if (event.probeId === 'cls-probe') {
    const formatInput = {
      value: event.value,
      cumulative: event.cumulative ?? event.maxSessionCumulative ?? 0,
      page: event.page ?? '',
      sources: event.sources ?? [],
      hadRecentInput: event.hadRecentInput ?? false,
      startTime: event.startTime ?? 0,
      ...(event.repeatCount != null && event.repeatCount > 1
        ? { repeatCount: event.repeatCount }
        : {}),
      ...(Number.isFinite(event.maxValue) ? { maxValue: event.maxValue } : {})
    }
    if (event.kind === 'cumulative') {
      console.warn(formatClsProbeWarnLine('cumulative', formatInput))
      return
    }
    if (event.kind === 'first' || event.kind === 'escalate' || event.kind === 'window_summary') {
      console.warn(formatClsProbeWarnLine('single', formatInput))
      return
    }
  }

  if (event.probeId === 'error-fingerprint' || event.probeId === 'warn-fingerprint') {
    if (event.kind === 'first' || event.kind === 'escalate' || event.kind === 'window_summary') {
      const tpl = event.templateId ? ` tpl=${event.templateId}` : ''
      const name = event.errorName ? ` err=${event.errorName}` : ''
      console.warn(
        `[yiveno][${event.probeId}] ${event.kind} sev=${event.severity}${tpl}${name} key=${event.aggregateKey} count=${event.count}`
      )
      return
    }
  }

  if (event.probeId === 'link-failure-rate') {
    if (event.kind === 'first' || event.kind === 'escalate' || event.kind === 'window_summary') {
      console.warn(
        `[yiveno][link-failure-rate] ${event.kind} sev=${event.severity} link=${event.linkName ?? ''} cause=${event.cause ?? ''} rate=${event.value} fail=${event.failureCount ?? '?'}/${event.sampleCount ?? '?'} streak=${event.consecutiveFailures ?? '?'}`
      )
      return
    }
  }

  if (event.probeId === 'sync-backlog') {
    if (event.kind === 'first' || event.kind === 'escalate' || event.kind === 'window_summary') {
      console.warn(
        `[yiveno][sync-backlog] ${event.kind} sev=${event.severity} ageMin=${event.backlogAgeMinutes ?? event.value} count=${event.backlogCount ?? '?'}`
      )
      return
    }
  }

  if (event.probeId === 'bridge-corroboration') {
    if (event.kind === 'first' || event.kind === 'escalate' || event.kind === 'window_summary') {
      console.warn(
        `[yiveno][bridge-corroboration] ${event.kind} sev=${event.severity} bt=${event.bridgeTermCount ?? '?'} sl=${event.sameLanguageBridgeCount ?? event.value} corr=${event.corroboratedDeliveryCount ?? '?'} pure=${event.pureSemanticDeliveryCount ?? '?'} strong=${event.strongCount ?? '?'}`
      )
      return
    }
  }

  if (event.kind === 'overflow') {
    console.warn(
      `[yiveno][metric-probe] overflow probeId=${event.probeId} droppedKeys≈${event.count} maxValue=${event.maxValue}`
    )
  }
}
