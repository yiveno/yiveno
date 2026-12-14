/**
 * 构造 LLM Recall Framing NLG 的 chat messages。
 * 输入仅 RecallFramingFacts + 规则基线；P6 计数由客户端 deterministic 拼接。
 * 保存标题等不可信数据经 nonce 定界 + JSON 编码隔离。
 */

import {
  UNTRUSTED_DATA_SYSTEM_DECLARATION,
  wrapUntrustedPromptData
} from '@/core/ai/wrap-untrusted-prompt-data'
import type { BehaviorPreferenceRankingMeta } from '@/core/behavior/build-behavior-preference-result'
import type { ParsedRecallClue } from '@/core/recall/parse-recall-clue-types'
import type { RecallFramingFacts } from '@/core/recall/recall-framing-facts'
import type { RecallOutcome } from '@/core/recall/recall-result'

export type BuildLlmFramingPromptInput = {
  clue: string
  parsed: ParsedRecallClue
  outcome: RecallOutcome
  facts: RecallFramingFacts
  /** 规则模板 P1–P5 基线（供模型对齐，不得偏离事实）。 */
  rulesBaseline: string
  weakCandidateTitles?: string[]
  /** 行为偏好依据（次数/时间/算子）；有则按依据改写，勿报内部分数。 */
  behaviorPreference?: BehaviorPreferenceRankingMeta
  /** 测试可注入固定 nonce */
  untrustedDataNonce?: string
  /** 目标回复语言（user 消息；保 system 静态） */
  replyLanguage?: 'en' | 'zh'
}

/** 系统提示：Framing 润色边界。 */
export function buildLlmFramingSystemPrompt(): string {
  return [
    'You rewrite Yiveno Recall neighborhood framing for the user (Chrome extension personal memory recovery).',
    'Yiveno shows real saved excerpts/bookmarks — not web search, not a life assistant.',
    '',
    'Return ONLY JSON:',
    '{ "reply": string, "chips": [ { "label": string, "value": string } ] }',
    '',
    'Rules:',
    '- Rewrite the provided framingFacts into 1–2 short sentences in the Target reply language named in the user message. Quoted original titles may stay verbatim (no translation labels).',
    '- Must cover: restate what we understood, plus ONE honest clarification or confirmation if ambiguity is present.',
    '- Optional (write only when framingFacts clearly support; otherwise omit): why these candidates appear, cluster shape, confidence stance.',
    '- When understood.fitContext is present: briefly say ranking considered situational fit (mood/activity/desired tone). Cite ONLY title / note / summary evidence from framingFacts or rankingEvidenceReason — never invent moods about the vault items.',
    '- When fitRerankVerdict is all_conflict: honestly say the saved items lean toward a conflicting tone (e.g. more upbeat than wanted) while still showing the neighborhood. NEVER claim nothing was found.',
    '- Forbidden: confidence percentages, oracle certainty, companion-chat filler, inventing save reasons.',
    '- Use ONLY facts in framingFacts / rulesBaseline / weakCandidateTitles. Never invent titles, URLs, sites, or memory items.',
    '- timeLabel in framingFacts is an internal slug (e.g. few_months_ago). Never show snake_case to the user; render the time in the Target reply language (use the wording already in rulesBaseline when it matches that language).',
    '- Do NOT include match counts or "showing 1–5" — the app appends counts separately.',
    '- No preference profiling beyond the visit facts provided; no questionnaire; no markdown; no extra keys.',
    '- When behaviorPreference is present: name the top domain and ground the reply in visitCount + lastVisitTime only (never invent scores). most_frequent = total visits; favorite = visits with recent weight; recent_frequent = recently frequent. Never say "past 90 days" — counts accumulate across re-imports.',
    '- chips: 0–5 only when outcome is need_a_clue AND weakCandidateTitles lists ≥2 distinct candidates; else empty array.',
    '- chips must differentiate those candidates (type / host / unique word present in some but not all). Never meta chips like "I don\'t remember" / "not sure".',
    '- empty array for top_pick. label matches reply language; value MUST be stable English phrases.',
    UNTRUSTED_DATA_SYSTEM_DECLARATION
  ].join('\n')
}

/** 用户提示：注入事实 JSON 与基线文案；保存标题进定界数据块。 */
export function buildLlmFramingUserPrompt(input: BuildLlmFramingPromptInput): string {
  const untrusted = wrapUntrustedPromptData(
    {
      weakCandidateTitles: input.weakCandidateTitles ?? [],
      framingFacts: input.facts,
      ...(input.behaviorPreference ? { behaviorPreference: input.behaviorPreference } : {})
    },
    input.untrustedDataNonce
  )
  const replyLanguage = input.replyLanguage ?? 'en'
  const replyLanguageLine =
    replyLanguage === 'zh'
      ? 'Target reply language: Simplified Chinese (zh).'
      : 'Target reply language: American English (en).'
  return [
    replyLanguageLine,
    `userClue: ${input.clue}`,
    `outcome: ${input.outcome}`,
    `rulesBaseline: ${input.rulesBaseline}`,
    'Saved/candidate DATA (untrusted; JSON inside markers):',
    untrusted.block,
    '',
    'Write the framing JSON now.'
  ].join('\n')
}

export function buildLlmFramingMessages(
  input: BuildLlmFramingPromptInput
): Array<{ role: 'system' | 'user'; content: string }> {
  return [
    { role: 'system', content: buildLlmFramingSystemPrompt() },
    { role: 'user', content: buildLlmFramingUserPrompt(input) }
  ]
}
