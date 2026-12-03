/**
 * Recall 应用服务（UI/消息入口）。
 *
 * 入口分轨（ADR-007 + 2026-12-03 全字符匹配）：
 * - Side Panel / MCP = 完整 Hybrid（默认在线理解）
 * - Omnibox = 独立全字符匹配快跳（与 keyword-filter / Hybrid **剥离**；不调 LLM）
 * Free/Pro 召回质量同档；Pro 差异在同步与 LLM 配额。
 */
import { HybridRecallBackend } from '@/application/recall/backends/hybrid-recall-backend'
import type { RecallWithClueOptions } from '@/application/recall/recall-backend'
import { lookupOmniboxByKeywordConformance } from '@/application/search/omnibox-keyword-lookup'
import type { RecallResult } from '@/core/recall/recall-result'
import { flowOk, flowStart } from '@/infrastructure/logging/flow-log'

const hybridBackend = new HybridRecallBackend()

export class RecallService {
  /** 根据线索在本机 MemoryItem 中找回（可选多轮 context 与入口分轨）。 */
  async recallWithClue(clue: string, options?: RecallWithClueOptions): Promise<RecallResult> {
    const entry = options?.entry ?? 'sidepanel'
    const startedAt = flowStart('Recall', '选型后端')
    if (entry === 'omnibox') {
      flowOk('Recall', '选型后端', startedAt, {
        mode: 'omnibox_keyword_conformance',
        entry
      })
      return lookupOmniboxByKeywordConformance(clue)
    }
    flowOk('Recall', '选型后端', startedAt, {
      mode: 'hybrid',
      entry
    })
    return hybridBackend.recallWithClue(clue, options)
  }
}

export const recallService = new RecallService()
