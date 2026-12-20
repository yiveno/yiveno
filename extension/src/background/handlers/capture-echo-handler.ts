/**
 * 保存时回响：SW 内查库 + 解析；shown 埋点在 content 展示 DOM 后另报。
 * 开关关 / 冷却中 → 早退不查库或不返回命中。
 */

import { searchVaultByOmniboxKeyword } from '@/application/vault/vault-keyword-search'
import { buildCaptureEchoPresentation } from '@/core/recall/capture-echo-presentation'
import type { CaptureEchoUiPresentation } from '@/core/recall/capture-echo-ui'
import { buildCaptureEchoVaultQuery, resolveCaptureEcho } from '@/core/recall/resolve-capture-echo'
import { getMemoryItemOpenHref } from '@/core/recall/memory-open-href'
import {
  parseCaptureEchoOpenClickedPayload,
  parseCaptureEchoShownPayload,
  parseResolveCaptureEchoPayload,
  type CaptureEchoOpenClickedResponse,
  type CaptureEchoShownResponse,
  type MemoryBackgroundResponse,
  type ResolveCaptureEchoSuccessResponse
} from '@/core/messaging/memory-messages'
import {
  recordCaptureEchoOpenClicked,
  recordCaptureEchoShown
} from '@/infrastructure/analytics/capture-echo-telemetry'
import { t } from '@/infrastructure/i18n/t'
import { getUserSettings } from '@/infrastructure/settings/user-settings-service'
import {
  isCaptureEchoOnCooldown,
  markCaptureEchoCooldown,
  readCaptureEchoCooldownBag
} from '@/infrastructure/storage/capture-echo-cooldown-storage'
import { logger } from '@/infrastructure/logging/logger'

function toErrorResponse(error: unknown): MemoryBackgroundResponse {
  return {
    ok: false,
    errorCode: 'MEMORY_OPERATION_FAILED',
    error: error instanceof Error ? error.message : String(error)
  }
}

/** 划词保存后回响：候选池检索 → Top1 解析 → 展示 DTO（不计 shown）。 */
export async function handleResolveCaptureEcho(
  payload: unknown
): Promise<ResolveCaptureEchoSuccessResponse | MemoryBackgroundResponse> {
  try {
    const settings = await getUserSettings()
    if (!settings.captureEchoEnabled) {
      logger.info('Capture', '保存时回响已关，跳过解析', { path: 'resolve_disabled' })
      return { ok: true, echo: null }
    }

    const input = parseResolveCaptureEchoPayload(payload)
    const query = buildCaptureEchoVaultQuery(input.selectedText)
    if (!query) {
      return { ok: true, echo: null }
    }

    // 回响候选 = 已入库 Memory 仅；显式关闭书签并集（Vault/Omnibox 默认仍并集）
    const result = await searchVaultByOmniboxKeyword({
      query,
      limit: 50,
      offset: 0,
      includeChromeBookmarkLeaves: false
    })
    const hit = resolveCaptureEcho({
      selectedText: input.selectedText,
      candidates: result.items,
      ...(input.excludeItemId ? { excludeItemId: input.excludeItemId } : {})
    })
    if (!hit) {
      return { ok: true, echo: null }
    }

    const cooldown = await readCaptureEchoCooldownBag()
    if (isCaptureEchoOnCooldown(cooldown, hit.item.id)) {
      logger.info('Capture', '保存时回响冷却中，跳过该旧存', {
        memoryItemId: hit.item.id,
        path: 'resolve_cooldown'
      })
      return { ok: true, echo: null }
    }

    const presentation = buildCaptureEchoPresentation(hit, {
      t,
      ...(input.locale ? { locale: input.locale } : {})
    })
    if (!presentation) {
      return { ok: true, echo: null }
    }

    const detailPageUrl = chrome.runtime.getURL('detail.html')
    const openHref = getMemoryItemOpenHref(presentation.item, { detailPageUrl })
    const echo: CaptureEchoUiPresentation = {
      memoryItemId: presentation.memoryItemId,
      openHref,
      relativeTime: presentation.relativeTime,
      hasNote: presentation.hasNote,
      preview: presentation.preview,
      tier: hit.tier
    }

    return { ok: true, echo }
  } catch (error) {
    logger.warn('Capture', '保存时回响解析失败', {
      error: error instanceof Error ? error.message : String(error)
    })
    return toErrorResponse(error)
  }
}

/** content 已把回响写进 DOM 后记 shown，并写入冷却。 */
export async function handleCaptureEchoShown(
  payload: unknown
): Promise<CaptureEchoShownResponse | MemoryBackgroundResponse> {
  try {
    const input = parseCaptureEchoShownPayload(payload)
    const telemetrySession = recordCaptureEchoShown({
      memoryItemId: input.memoryItemId,
      tier: input.tier
    })
    await markCaptureEchoCooldown(input.memoryItemId)
    return { ok: true, telemetrySession }
  } catch (error) {
    return toErrorResponse(error)
  }
}

/** 回响「展开参考」点击埋点。 */
export function handleCaptureEchoOpenClicked(
  payload: unknown
): CaptureEchoOpenClickedResponse | MemoryBackgroundResponse {
  try {
    const session = parseCaptureEchoOpenClickedPayload(payload)
    recordCaptureEchoOpenClicked(session)
    return { ok: true }
  } catch (error) {
    return toErrorResponse(error)
  }
}
