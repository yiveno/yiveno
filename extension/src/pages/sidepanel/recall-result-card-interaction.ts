/** Recall 结果卡三出口：卡面 / 标题链 / 悬停「打开原文」。Side Panel 内一律 preventDefault，经 SW 导航。 */

export type RecallCardOpenExit = 'card' | 'title' | 'hover_open'

export type RecallCardClickAction =
  | {
      type: 'open'
      payload: { id: string; url: string; openInNewTab: boolean; rank?: number }
    }
  | { type: 'noop' }

/**
 * 定版三出口：
 * - card：进 Yiveno 详情（当前页；⌘/Ctrl → 新标签）；键盘 Enter 同此
 * - title：原文链接当前页打开（⌘/Ctrl → 新标签）；无原文则 noop
 * - hover_open：原文固定新标签
 */
export function resolveRecallCardOpenAction(input: {
  exit: RecallCardOpenExit
  memoryItemId: string
  detailUrl: string
  sourceUrl: string | null
  rank?: number
  metaKey?: boolean
  ctrlKey?: boolean
}): RecallCardClickAction {
  const rankPart = input.rank !== undefined ? { rank: input.rank } : {}
  const modifierNewTab = Boolean(input.metaKey || input.ctrlKey)

  if (input.exit === 'card') {
    return {
      type: 'open',
      payload: {
        id: input.memoryItemId,
        url: input.detailUrl,
        openInNewTab: modifierNewTab,
        ...rankPart
      }
    }
  }

  const sourceUrl = input.sourceUrl?.trim() || null
  if (!sourceUrl) {
    return { type: 'noop' }
  }

  if (input.exit === 'title') {
    return {
      type: 'open',
      payload: {
        id: input.memoryItemId,
        url: sourceUrl,
        openInNewTab: modifierNewTab,
        ...rankPart
      }
    }
  }

  return {
    type: 'open',
    payload: {
      id: input.memoryItemId,
      url: sourceUrl,
      openInNewTab: true,
      ...rankPart
    }
  }
}

/** 卡面点击 / Enter：目标 URL 已是详情页时的薄封装。 */
export function resolveRecallCardClickAction(input: {
  memoryItemId: string
  url: string
  rank?: number
  metaKey: boolean
  ctrlKey: boolean
}): RecallCardClickAction {
  return resolveRecallCardOpenAction({
    exit: 'card',
    memoryItemId: input.memoryItemId,
    detailUrl: input.url,
    sourceUrl: null,
    metaKey: input.metaKey,
    ctrlKey: input.ctrlKey,
    ...(input.rank !== undefined ? { rank: input.rank } : {})
  })
}
