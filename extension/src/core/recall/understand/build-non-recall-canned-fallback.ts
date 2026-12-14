/**
 * L1 非召回回复：schema / 门禁失败时的确定性 canned（不二次调用、不 reask）。
 * 与 L0 闭集 canned 分离——此处只兜底模型坏回复。
 * 语言跟 {@link resolveReplyLanguage} 决策，不再自建 CJK 占比。
 */

import type { RecallClueIntent } from '@/core/recall/parse-recall-clue-types'
import type { StickyReplyLanguage } from '@/core/recall/understand/resolve-reply-language'

const FALLBACK_ZH = '这句我先接住了——想找存过的东西的话，跟我说你记得的线索就行。'
const FALLBACK_EN =
  "Got it — if you're looking for something you saved, just tell me what you remember."
const FALLBACK_DELETE_ZH = '我绝不会删任何东西。想找存过的，跟我说线索就行。'
const FALLBACK_DELETE_EN =
  'I never delete anything. If you want to find something you saved, tell me what you remember.'

const DELETE_CLUE = /删|删除|delete|remove|清空/i

/**
 * 按决策语言与意图产出 canned 回落文案。
 * @param replyLanguage 已决议的 sticky 语言（en|zh）
 */
export function buildNonRecallCannedFallback(
  clue: string,
  intent: RecallClueIntent | undefined,
  replyLanguage: StickyReplyLanguage = 'en'
): string {
  const zh = replyLanguage === 'zh'
  if (intent === 'instruction' && DELETE_CLUE.test(clue)) {
    return zh ? FALLBACK_DELETE_ZH : FALLBACK_DELETE_EN
  }
  return zh ? FALLBACK_ZH : FALLBACK_EN
}
