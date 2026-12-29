/**
 * Side Panel Idle 空态展示模型（纯函数；云拉取/失败由调用方先分流）。
 */
import type { RecallShellTextSegment } from '@/core/recall/recall-shell-empty-copy'
import type { TranslateFn } from '@/core/i18n/translate'

/** Idle 主区展示载荷（云态与 welcome 瘦身共用）。 */
export type SidePanelIdleEmptyDisplay = {
  title: string
  body: string
  bodySegments?: RecallShellTextSegment[] | undefined
  showProgressBar: boolean
  progressRatio: number | null
  showSpinner: boolean
  showRetry: boolean
  suppressBookmarkCta: boolean
  /** true = ready idle welcome 瘦身：单行邀请，无 AppEmptyState / icon */
  slimInvite: boolean
}

/**
 * idleEmptyCopy 为空时走 welcome 瘦身；有 copy 时标准标题/正文。
 * 云拉取 / 失败由调用方在此之前短路。
 */
export function resolveIdleEmptyCopyDisplay(
  idleEmptyCopy: {
    title: string
    body: string
    bodySegments?: RecallShellTextSegment[]
  } | null,
  translate: TranslateFn
): SidePanelIdleEmptyDisplay {
  if (idleEmptyCopy == null) {
    return {
      title: '',
      body: translate('popup_welcome_invite'),
      showProgressBar: false,
      progressRatio: null,
      showSpinner: false,
      showRetry: false,
      suppressBookmarkCta: false,
      slimInvite: true
    }
  }
  return {
    title: idleEmptyCopy.title,
    body: idleEmptyCopy.body,
    bodySegments: idleEmptyCopy.bodySegments,
    showProgressBar: false,
    progressRatio: null,
    showSpinner: false,
    showRetry: false,
    suppressBookmarkCta: false,
    slimInvite: false
  }
}
