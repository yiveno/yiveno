/**
 * 语音快捷键自动打开的首选候选：列表第一个 = topPick ?? alsoPossible[0]。
 * 纯函数、无副作用；放 core 以免 Side Panel 静态拖入 application/voice-recall-open 闭包。
 */

import type { RecallMatch, RecallResult } from '@/core/recall/recall-result'

/** 首选 = topPick ?? alsoPossible[0]；不设信度门 / 分差门。 */
export function pickVoiceRecallOpenCandidate(result: RecallResult): RecallMatch | null {
  return result.topPick ?? result.alsoPossible[0] ?? null
}

/** 是否为零候选（只通知、不打开）。 */
export function isVoiceRecallEmptyNoMatch(result: RecallResult): boolean {
  return pickVoiceRecallOpenCandidate(result) === null
}
