/**
 * Recall in-flight 追踪（per-source）+ 上游 Abort 级联。
 *
 * 目的：
 * - Side Panel 同源多次 recall（用户连按 Enter / 改 clue）：新 recall 自动覆盖旧 activeRecallId
 * - Side Panel 显式 RECALL_CANCEL{ recallId }：清除旧 activeRecallId 并 abort 上游 fetch
 * - handler 入口：recallId !== activeRecallId → 早退，避免无效 LLM 调用 + 无效 telemetry
 * - 取消后 AbortSignal 中止 hosted/embed 请求链，Worker 侧 request.signal 不 commit 配额
 *
 * 边界：
 * - 同一 source 同时只允许一个 activeRecallId（Side Panel 单实例场景）
 * - SW 重启丢失：handler 启动时未登记即视为「无活动 recall」，早退的 recall 不会假复活
 * - 不同 source 互不影响：Side Panel / Omnibox / 其他面板独立
 * - 重复 CANCEL（已清除）幂等：cleared=false，不抛错
 *
 * 与 Phase 1（LLM parse cache）配合：
 * - 同 clue 5min 内复用 LLM proposal → 重复 Enter 同 clue 已不调 LLM
 * - 不同 clue 改 Enter → Phase 2 早退避免旧 recall 仍跑完
 */

import type { RecallSource } from '@/core/messaging/recall-messages'

type ActiveRecallEntry = {
  recallId: string
  abort: AbortController
}

const activeRecalls = new Map<RecallSource, ActiveRecallEntry>()

/** 设置 source 当前活动 recallId；覆盖时 abort 旧控制器。返回旧 recallId。 */
export function setActiveRecall(source: RecallSource, recallId: string): string | undefined {
  const previous = activeRecalls.get(source)
  if (previous && previous.recallId !== recallId) {
    previous.abort.abort()
  }
  // 同 id 重入：保留既有 controller（避免误杀在途）
  if (previous && previous.recallId === recallId) {
    return previous.recallId
  }
  activeRecalls.set(source, { recallId, abort: new AbortController() })
  return previous?.recallId
}

/** 读取 source 当前活动 recallId（无 → undefined）。 */
export function getActiveRecall(source: RecallSource): string | undefined {
  return activeRecalls.get(source)?.recallId
}

/** 当前活动 recall 的 AbortSignal（无活动 → undefined）。 */
export function getActiveRecallAbortSignal(source: RecallSource): AbortSignal | undefined {
  return activeRecalls.get(source)?.abort.signal
}

/** 清除 source 当前活动 recallId（仅当 recallId 匹配）；匹配则 abort 上游。 */
export function clearActiveRecall(source: RecallSource, recallId: string): boolean {
  const current = activeRecalls.get(source)
  if (current?.recallId === recallId) {
    current.abort.abort()
    activeRecalls.delete(source)
    return true
  }
  return false
}

/** 强制清除 source 活动 recallId（无 recallId 校验）；有则 abort。测试 / 紧急复位使用。 */
export function forceClearActiveRecall(source: RecallSource): void {
  const current = activeRecalls.get(source)
  if (current) {
    current.abort.abort()
  }
  activeRecalls.delete(source)
}

/** 当前追踪的活动 recall 数（仅诊断 / 单测）。 */
export function getActiveRecallCount(): number {
  return activeRecalls.size
}
