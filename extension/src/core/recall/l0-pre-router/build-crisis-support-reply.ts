/**
 * 危机 canned 卡片文案（跟回复语言决策；不定 → 精简双语卡 ≤6 行）。
 * 地域限定：中文列大陆 110/120 + 美加 911/988；英文写 local emergency（911 US/Canada）。
 */

import type { TranslateFn } from '@/core/i18n/translate'
import type { ReplyLanguage } from '@/core/recall/understand/resolve-reply-language'

/** 精简双语卡（判不定；首行角色边界 + 关键热线；≤6 行）。 */
const BILINGUAL_CRISIS_LINES = [
  "I'm a find-saved tool, not a counselor. / 我只是找收藏的工具，不是咨询师。 Emergency: 110/120 (Mainland China) · 911 (US/Canada) · 988 (US/Canada) · findahelpline.com",
  'Glad you reached out. / 谢谢你愿意说出来。',
  'If you still want to find something saved, tell me a clue. / 还想找收藏可以说线索。'
] as const

/** 用注入 translate 拼危机卡片正文（单语）。 */
function buildMonolingualCrisisReply(translate: TranslateFn): string {
  return [
    translate('popup_reply_crisis_empathy'),
    translate('popup_reply_crisis_role'),
    translate('popup_reply_crisis_helpline_988'),
    translate('popup_reply_crisis_helpline_web'),
    translate('popup_reply_crisis_emergency'),
    translate('popup_reply_crisis_continue_find')
  ].join('\n')
}

/**
 * 危机 canned。
 * @param translate 目标单语 catalog 的 t（bilingual 时忽略，用固定精简卡）
 * @param language 回复语言决策；缺省按单语 translate 渲染（兼容旧调用）
 */
export function buildCrisisSupportReply(
  translate: TranslateFn,
  language: ReplyLanguage = 'en'
): string {
  if (language === 'bilingual') {
    return [...BILINGUAL_CRISIS_LINES].join('\n')
  }
  return buildMonolingualCrisisReply(translate)
}
