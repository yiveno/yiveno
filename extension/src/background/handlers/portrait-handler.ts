/**
 * 画像 B 层：晋升 / dismiss 矛盾 / 批准 / 忽略 / 摘要直达 / 聚类与叙事。
 */

import {
  approvePortraitFact,
  declinePortraitFact,
  promotePortraitOnConfirm,
  refutePortraitOnDismiss
} from '@/application/portrait/promote-portrait-facts'
import { generatePortraitClusters } from '@/application/portrait/generate-portrait-clusters'
import { generatePortraitNarrative } from '@/application/portrait/generate-portrait-narrative'
import { loadPortraitSummary } from '@/application/portrait/resolve-portrait-inspect'
import {
  parseGeneratePortraitClustersPayload,
  parseGeneratePortraitNarrativePayload,
  parsePortraitFactIdPayload,
  parsePortraitPromotePayload,
  parsePortraitRefutePayload,
  type GeneratePortraitClustersResponse,
  type GeneratePortraitNarrativeResponse,
  type GetPortraitSummaryResponse,
  type PortraitMutationResponse
} from '@/core/messaging/recall-messages'
import type { PortraitSummaryViewModel } from '@/core/portrait/render-portrait-summary'
import { logger } from '@/infrastructure/logging/logger'

export async function handlePortraitPromoteOnConfirm(
  payload: unknown
): Promise<PortraitMutationResponse> {
  try {
    const parsed = parsePortraitPromotePayload(payload)
    await promotePortraitOnConfirm({ conditions: parsed.conditions })
    return { ok: true }
  } catch (error) {
    logger.warn('Portrait', '晋升失败', {
      error: error instanceof Error ? error.message : String(error)
    })
    return {
      ok: false,
      errorCode: 'PORTRAIT_FAILED',
      error: error instanceof Error ? error.message : String(error)
    }
  }
}

export async function handlePortraitRefuteOnDismiss(
  payload: unknown
): Promise<PortraitMutationResponse> {
  try {
    const parsed = parsePortraitRefutePayload(payload)
    await refutePortraitOnDismiss({
      ...(parsed.conditions ? { conditions: parsed.conditions } : {}),
      ...(parsed.domainValues ? { domainValues: parsed.domainValues } : {}),
      ...(parsed.factIds ? { factIds: parsed.factIds } : {})
    })
    return { ok: true }
  } catch (error) {
    logger.warn('Portrait', 'dismiss 矛盾失败', {
      error: error instanceof Error ? error.message : String(error)
    })
    return {
      ok: false,
      errorCode: 'PORTRAIT_FAILED',
      error: error instanceof Error ? error.message : String(error)
    }
  }
}

export async function handlePortraitApproveFact(
  payload: unknown
): Promise<PortraitMutationResponse> {
  try {
    const parsed = parsePortraitFactIdPayload(payload)
    const next = await approvePortraitFact(parsed.factId)
    if (!next) {
      return { ok: false, errorCode: 'PORTRAIT_FAILED', error: 'fact_not_found' }
    }
    return { ok: true }
  } catch (error) {
    return {
      ok: false,
      errorCode: 'PORTRAIT_FAILED',
      error: error instanceof Error ? error.message : String(error)
    }
  }
}

export async function handlePortraitDeclineFact(
  payload: unknown
): Promise<PortraitMutationResponse> {
  try {
    const parsed = parsePortraitFactIdPayload(payload)
    const next = await declinePortraitFact(parsed.factId)
    if (!next) {
      return { ok: false, errorCode: 'PORTRAIT_FAILED', error: 'fact_not_found' }
    }
    return { ok: true }
  } catch (error) {
    return {
      ok: false,
      errorCode: 'PORTRAIT_FAILED',
      error: error instanceof Error ? error.message : String(error)
    }
  }
}

/** Side Panel 常驻入口：本机直达画像摘要（不经意图解析）。 */
export async function handleGetPortraitSummary(): Promise<GetPortraitSummaryResponse> {
  try {
    return { ok: true, summary: await loadPortraitSummary() }
  } catch (error) {
    return {
      ok: false,
      errorCode: 'PORTRAIT_FAILED',
      error: error instanceof Error ? error.message : String(error)
    }
  }
}

/** 待确认项语义聚类（失败回退由 application 层共现保证）。 */
export async function handleGeneratePortraitClusters(
  payload: unknown
): Promise<GeneratePortraitClustersResponse> {
  try {
    const parsed = parseGeneratePortraitClustersPayload(payload)
    const result = await generatePortraitClusters({
      items: parsed.items,
      locale: parsed.locale
    })
    return {
      ok: true,
      clusters: result.clusters,
      source: result.source,
      signature: result.signature
    }
  } catch (error) {
    logger.warn('Portrait', '语义聚类失败', {
      error: error instanceof Error ? error.message : String(error)
    })
    return {
      ok: false,
      errorCode: 'PORTRAIT_FAILED',
      error: error instanceof Error ? error.message : String(error)
    }
  }
}

/** 画像总述 LLM 叙事（失败回退确定性文案）。 */
export async function handleGeneratePortraitNarrative(
  payload: unknown
): Promise<GeneratePortraitNarrativeResponse> {
  try {
    const parsed = parseGeneratePortraitNarrativePayload(payload)
    // 线缆精简视图补空 hiddenPendingItems（叙事内容点不读该项）
    const view = {
      ...parsed.view,
      hiddenPendingItems: []
    } as PortraitSummaryViewModel
    const result = await generatePortraitNarrative({
      view,
      locale: parsed.locale
    })
    return { ok: true, text: result.text, source: result.source }
  } catch (error) {
    logger.warn('Portrait', '叙事生成失败', {
      error: error instanceof Error ? error.message : String(error)
    })
    return {
      ok: false,
      errorCode: 'PORTRAIT_FAILED',
      error: error instanceof Error ? error.message : String(error)
    }
  }
}
