/** Vite alias：@/application/recall/load-link-status-hints */
import type { RecallLinkStatusHint } from '@/core/recall/keyword-filter'

export async function loadLinkStatusHintsByItemId(): Promise<Map<string, RecallLinkStatusHint>> {
  return new Map()
}
