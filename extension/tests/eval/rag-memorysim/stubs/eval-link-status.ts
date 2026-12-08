/** Vite alias：@/application/recall/load-link-status-hints */
import type { RecallLinkStatusHint } from '@/core/recall/keyword-filter'

export async function loadLinkStatusHintsByItemIds(
  _sourceMemoryItemIds: readonly string[]
): Promise<Map<string, RecallLinkStatusHint>> {
  return new Map()
}
