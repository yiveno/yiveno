/**
 * DEV：Service Worker 全局挂载 TTE / 可见进展遥测读取，便于 DevTools / MCP 自检。
 * 仅 import.meta.env.DEV。
 *
 * 用法（SW 控制台或经消息桥）：
 *   await yiveno.listRecallTelemetryEvents()
 *   await yiveno.summarizeVisibleProgressTelemetry()
 *   await yiveno.getLastSaneFusionDecision()
 *   await yiveno.getLastBridgeCorroborationDecision()
 *   await yiveno.getBridgeCorroborationDecisionRing()
 *
 * 总索引：yiveno-docs/specs/engineering/DEV-调试API.md
 */

import type { RecallTelemetryEvent } from '@/core/recall/recall-telemetry'
import {
  summarizeVisibleProgressTelemetry,
  type VisibleProgressTelemetrySummary
} from '@/core/recall/summarize-visible-progress-telemetry'
import { listRecallTelemetryEvents } from '@/infrastructure/analytics/recall-telemetry-store'
import {
  getBridgeCorroborationDevDecisionRing,
  getLastBridgeCorroborationDevDecision,
  type BridgeCorroborationDevDecision
} from '@/infrastructure/debug/bridge-corroboration-dev-decision-store'
import {
  getLastSaneFusionDevDecision,
  type SaneFusionDevDecision
} from '@/infrastructure/debug/sane-fusion-dev-decision-store'

type TelemetryDebugHost = {
  yiveno?: {
    listRecallTelemetryEvents?: () => Promise<RecallTelemetryEvent[]>
    summarizeVisibleProgressTelemetry?: () => Promise<VisibleProgressTelemetrySummary>
    getLastSaneFusionDecision?: () => Promise<SaneFusionDevDecision | null>
    getLastBridgeCorroborationDecision?: () => Promise<BridgeCorroborationDevDecision | null>
    getBridgeCorroborationDecisionRing?: () => Promise<BridgeCorroborationDevDecision[]>
  }
}

/** 仅开发构建：挂到 Service Worker globalThis。 */
export function exposeRecallTelemetryDebug(): void {
  if (!import.meta.env.DEV) {
    return
  }

  const host = globalThis as typeof globalThis & TelemetryDebugHost
  host.yiveno = {
    ...(host.yiveno ?? {}),
    listRecallTelemetryEvents,
    summarizeVisibleProgressTelemetry: async () => {
      const events = await listRecallTelemetryEvents()
      return summarizeVisibleProgressTelemetry(events)
    },
    getLastSaneFusionDecision: getLastSaneFusionDevDecision,
    getLastBridgeCorroborationDecision: getLastBridgeCorroborationDevDecision,
    getBridgeCorroborationDecisionRing: getBridgeCorroborationDevDecisionRing
  }
  console.info(
    '[yiveno] DEV：SW 可用 yiveno.listRecallTelemetryEvents() / yiveno.summarizeVisibleProgressTelemetry() / yiveno.getLastSaneFusionDecision() / yiveno.getLastBridgeCorroborationDecision() / yiveno.getBridgeCorroborationDecisionRing()'
  )
}
