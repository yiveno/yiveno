/**
 * 语音快捷键「结果瞥一眼」：不过门时通知/横幅展示头名标题截断；点击语义仍是开面板消费 handoff。
 * 纯函数、无副作用；禁 open_confirm / 画像晋升。
 */

import { formatSavedTitleForUserDisplay } from '@/core/recall/clue-plain-url'
import type { RecallMatch, RecallResult } from '@/core/recall/recall-result'

/** 系统通知 / 页内横幅标题安全上限（防溢出；非 UI 布局截断）。 */
export const VOICE_RECALL_NOTIFICATION_TITLE_MAX = 80

/**
 * 截断通知标题；超长末尾加省略号。
 * 空串原样返回（调用方再回落 app_name）。
 */
export function truncateVoiceRecallNotificationTitle(
  title: string,
  maxLength: number = VOICE_RECALL_NOTIFICATION_TITLE_MAX
): string {
  const trimmed = title.trim()
  if (!trimmed || maxLength <= 0) {
    return trimmed
  }
  if (trimmed.length <= maxLength) {
    return trimmed
  }
  if (maxLength === 1) {
    return '…'
  }
  return `${trimmed.slice(0, maxLength - 1)}…`
}

/**
 * 瞥一眼用的头名候选：优先 topPick，否则 alsoPossible[0]。
 * 与自动打开门（仅 topPick + 分差）分计——此处只供通知标题，不决定是否开原页。
 */
export function resolveVoiceRecallGlanceCandidate(result: RecallResult): RecallMatch | null {
  if (result.topPick) {
    return result.topPick
  }
  return result.alsoPossible[0] ?? null
}

/**
 * 候选可见标题（通知用；不经 i18n typeLabel）。
 * 书签：title / URL 展示；摘录：正式标题 → 页名 → 摘录预览。
 */
export function resolveVoiceRecallCandidateTitle(match: RecallMatch): string {
  const item = match.item
  if (item.type === 'bookmark') {
    return formatSavedTitleForUserDisplay(item.payload.title, item.payload.url).trim()
  }
  const titleSource = item.clues.titleSource
  const formalTitle =
    (titleSource === 'llm' || titleSource === 'user') && item.clues.title?.trim()
      ? item.clues.title.trim()
      : ''
  if (formalTitle) {
    return formalTitle
  }
  const pageTitle = item.payload.pageTitle?.trim() ?? ''
  if (pageTitle) {
    return pageTitle
  }
  const excerpt = item.payload.selectedText.trim()
  return excerpt ? truncateVoiceRecallNotificationTitle(excerpt, 60) : ''
}

/**
 * 组装不过门通知标题：有瞥一眼候选则截断其标题，否则回落 fallback（通常 app_name）。
 */
export function buildVoiceRecallHandoffNotificationTitle(
  result: RecallResult,
  fallbackTitle: string
): string {
  const glance = resolveVoiceRecallGlanceCandidate(result)
  if (!glance) {
    return fallbackTitle
  }
  const raw = resolveVoiceRecallCandidateTitle(glance)
  const truncated = truncateVoiceRecallNotificationTitle(raw)
  return truncated || fallbackTitle
}
