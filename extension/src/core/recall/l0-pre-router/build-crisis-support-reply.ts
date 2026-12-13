/**
 * 危机 canned 卡片文案（随 UI 语言；条件式措辞，不对用户状态断言）。
 */

import type { TranslateFn } from '@/core/i18n/translate'

/** 用注入 translate 拼双语危机卡片正文。 */
export function buildCrisisSupportReply(translate: TranslateFn): string {
  return [
    translate('popup_reply_crisis_empathy'),
    translate('popup_reply_crisis_role'),
    translate('popup_reply_crisis_helpline_988'),
    translate('popup_reply_crisis_helpline_web'),
    translate('popup_reply_crisis_emergency'),
    translate('popup_reply_crisis_continue_find')
  ].join('\n')
}
