/**
 * PortraitPanel 对外 expose 契约（供 Side Panel 在异步组件下做 ref 类型）。
 */

import type { UiLocaleId } from '@/core/i18n/ui-locale'
import type { PortraitSummary } from '@/core/portrait/build-portrait-summary'
import type { PortraitSummaryViewModel } from '@/core/portrait/render-portrait-summary'

export type PortraitPanelExposed = {
  schedulePortraitClusterThenNarrative: (
    turnId: string,
    summary: PortraitSummary,
    initialView: PortraitSummaryViewModel,
    /** 对话路径跟回复语言；缺省 UI locale */
    replyLocale?: UiLocaleId
  ) => void
  handlePortraitApprove: (factId: string) => Promise<void>
  handlePortraitDecline: (factId: string) => Promise<void>
  handlePortraitApproveCluster: (factIds: string[]) => Promise<void>
  handlePortraitDeclineCluster: (factIds: string[]) => Promise<void>
}
