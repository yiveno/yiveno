/**
 * 语音快捷键自动打开的首选候选：仅 topPick。
 * alsoPossible / need_a_clue 不单独强开；须另过 {@link shouldAutoOpenRecallResult}。
 * 纯函数、无副作用；放 core 以免 Side Panel 静态拖入 application/voice-recall-open 闭包。
 */

import type { RecallMatch, RecallResult } from '@/core/recall/recall-result'

/** 首选 = topPick；alsoPossible[0] 不得冒充可自动打开候选。 */
export function pickVoiceRecallOpenCandidate(result: RecallResult): RecallMatch | null {
  return result.topPick ?? null
}

/** 是否为零候选（只交接通知、不打开）。 */
export function isVoiceRecallEmptyNoMatch(result: RecallResult): boolean {
  return result.topPick === null && result.alsoPossible.length === 0
}
