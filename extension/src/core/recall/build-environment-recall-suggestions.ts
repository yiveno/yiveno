/**
 * §7.1 环境弱芯片（闭集模板）：仅在有真实环境信号时给出。
 * 与 LLM 芯片同屏时由上层隐藏本列表（不抢主）。
 * 禁止 site/quote/note/type 固定银行。
 * 「当前站」已迁 composer 页上下文开关（boost/restrict）；不再以追问芯片把 host 塞进 clue。
 * 显示文案与填入线索分键；application 层分别 t()。
 */

import type { MessageKey } from '@/core/i18n/message-keys'

/** 环境芯片规格（label / value 均由 UI/application 经 t() 解析）。 */
export type EnvironmentRecallSuggestionSpec = {
  id: string
  /** 芯片显示文案 */
  labelKey: MessageKey
  /** 填入 composer 的线索文案（en 小写 surface 对齐 lexicon） */
  valueKey: MessageKey
}

export type BuildEnvironmentRecallSuggestionsInput = {
  /** 本轮线索（预留；刚存/刚打开芯片暂不读） */
  clueText?: string
  /**
   * 是否有「刚存」弱信号（近因 Capture / 近因书签）。
   * 无信号不得挂 just saved 芯片。
   */
  hasRecentlySavedSignal?: boolean
  /**
   * 是否有「刚打开」弱信号。
   * 无信号不得挂 opened recently 芯片。
   */
  hasRecentlyOpenedSignal?: boolean
}

/**
 * 按可用环境信号生成 0～N 个弱芯片规格。
 * 调用方：仅 `need_a_clue` / 窄 top_pick 且无 LLM 芯片时挂载。
 */
export function buildEnvironmentRecallSuggestions(
  input: BuildEnvironmentRecallSuggestionsInput
): EnvironmentRecallSuggestionSpec[] {
  const out: EnvironmentRecallSuggestionSpec[] = []

  if (input.hasRecentlySavedSignal) {
    out.push({
      id: 'env-just-saved',
      labelKey: 'popup_env_chip_just_saved',
      valueKey: 'popup_env_chip_just_saved_value'
    })
  }

  if (input.hasRecentlyOpenedSignal) {
    out.push({
      id: 'env-just-opened',
      labelKey: 'popup_env_chip_just_opened',
      valueKey: 'popup_env_chip_just_opened_value'
    })
  }

  return out
}
