/** Recall 结果卡点击意图（Side Panel 内一律 preventDefault，经 SW 导航）。 */

export type RecallCardClickAction =
  | {
      type: 'open'
      payload: { id: string; url: string; openInNewTab: boolean; rank?: number }
    }
  | { type: 'noop' }

export function resolveRecallCardClickAction(input: {
  memoryItemId: string
  url: string
  rank?: number
  metaKey: boolean
  ctrlKey: boolean
}): RecallCardClickAction {
  return {
    type: 'open',
    payload: {
      id: input.memoryItemId,
      url: input.url,
      openInNewTab: input.metaKey || input.ctrlKey,
      ...(input.rank !== undefined ? { rank: input.rank } : {})
    }
  }
}
