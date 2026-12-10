/**
 * 结果卡悬停预览：延迟显示 / 离开取消；纯逻辑便于单测。
 * 摆放：与锚定列表项等宽，叠在上方或下方相邻子项上（盖住邻项）；不撑开列表布局。
 * 不触发任何网络或标签导航。
 */

/** 悬停多久后出浮层（避免划过闪烁；设计标准 §6.2.6）。 */
export const RECALL_CARD_PREVIEW_HOVER_DELAY_MS = 600

/** 浮层与锚定卡之间的缝（对齐结果组 gap ≈ --space-xs）。 */
export const RECALL_CARD_PREVIEW_GAP_PX = 8

/** 浮层相对 panel 边缘的最小内边距。 */
export const RECALL_CARD_PREVIEW_EDGE_PADDING_PX = 8

/** 无邻项实测高度时，用锚定卡高度估「盖住一格」。 */
export const RECALL_CARD_PREVIEW_MIN_COVER_PX = 72

export type HoverPreviewPlacement = {
  top: number
  left: number
  width: number
  /** 至少盖住相邻子项的目标高度（内容更高时在 maxHeight 内滚动）。 */
  height: number
  maxHeight: number
  /** 相对锚定卡：盖住下方邻项或上方邻项 */
  side: 'below' | 'above'
}

/**
 * 将浮层按锚定卡摆进 panel：等宽、盖住上方或下方相邻子项。
 * - 首项（下方空间更大）→ below；末项（上方更大）→ above
 * - 两侧都不够时取较大侧并夹紧高度；position:fixed → 不引发布局移位
 * 坐标相对 viewport。
 */
export function placeHoverPreviewInPanel(input: {
  panel: Pick<DOMRect, 'top' | 'left' | 'right' | 'bottom' | 'width' | 'height'>
  /** 当前结果卡壳 getBoundingClientRect */
  anchor: Pick<DOMRect, 'left' | 'top' | 'right' | 'bottom' | 'width' | 'height'>
  /** 相邻子项高度；缺省用锚定卡高（同列近似等高） */
  neighborHeight?: number
  gapPx?: number
  edgePaddingPx?: number
  /** 内容估高；大于邻项时抬高浮层目标高（仍受可用空间夹紧） */
  previewHeightEstimate?: number
}): HoverPreviewPlacement {
  const pad = input.edgePaddingPx ?? RECALL_CARD_PREVIEW_EDGE_PADDING_PX
  const gap = input.gapPx ?? RECALL_CARD_PREVIEW_GAP_PX
  const panel = input.panel
  const anchor = input.anchor

  const width = Math.min(Math.max(0, anchor.width), Math.max(0, panel.width - pad * 2))
  const minLeft = panel.left + pad
  const maxLeft = panel.right - width - pad
  const left = Math.min(Math.max(anchor.left, minLeft), Math.max(minLeft, maxLeft))

  const neighborH = Math.max(
    input.neighborHeight ?? anchor.height,
    RECALL_CARD_PREVIEW_MIN_COVER_PX
  )
  const contentH = Math.max(neighborH, input.previewHeightEstimate ?? neighborH)

  const spaceBelow = Math.max(0, panel.bottom - pad - (anchor.bottom + gap))
  const spaceAbove = Math.max(0, anchor.top - gap - (panel.top + pad))

  const side: 'below' | 'above' =
    spaceBelow < neighborH && spaceAbove > spaceBelow ? 'above' : 'below'

  if (side === 'below') {
    const top = anchor.bottom + gap
    const maxHeight = Math.max(0, spaceBelow)
    const height = Math.min(contentH, Math.max(neighborH, maxHeight))
    return {
      top,
      left,
      width,
      height: Math.min(height, maxHeight),
      maxHeight,
      side
    }
  }

  const maxHeight = Math.max(0, spaceAbove)
  const height = Math.min(contentH, Math.max(neighborH, maxHeight))
  const usedHeight = Math.min(height, maxHeight)
  const top = anchor.top - gap - usedHeight
  return {
    top,
    left,
    width,
    height: usedHeight,
    maxHeight,
    side
  }
}

/**
 * 悬停预览锚定的会话滚动根（`.recall-body`）。
 * 浮层 `position: fixed` 不跟列表滚；会话区一滚就必须收起，否则盖住内容。
 */
export function resolveRecallHoverPreviewScrollRoot(from: Element | null): HTMLElement | null {
  if (!from) {
    return null
  }
  return from.closest('.recall-body')
}

/**
 * 会话区滚动 → 收起悬停预览（含延迟未出层时取消）。
 * 不锁滚动：预览是 ephemeral 悬停层，不是模态。
 */
export function bindHoverPreviewScrollDismiss(
  scrollRoot: EventTarget | null,
  onDismiss: () => void
): () => void {
  if (!scrollRoot) {
    return () => {}
  }
  const handler = (): void => {
    onDismiss()
  }
  scrollRoot.addEventListener('scroll', handler, { passive: true })
  return () => {
    scrollRoot.removeEventListener('scroll', handler)
  }
}

/**
 * 悬停预览打开时：Escape 单独收起浮层（AUD-14）。
 * 默认不挪焦点（鼠标悬停出层时焦点可能仍在别处）；仅显式传 restoreFocusTo 才还原。
 * 仅在本挂载面监听；与 Vault 查找框 Escape 各管各的。
 */
export function bindHoverPreviewEscapeDismiss(input: {
  /** 是否应响应 Escape（通常=浮层可见） */
  shouldDismiss: () => boolean
  onDismiss: () => void
  /**
   * 可选：收起后焦点回到的触发卡片。
   * Recall 悬停预览默认不传（不移走焦点）。
   */
  restoreFocusTo?: HTMLElement | null
  target?: EventTarget | null
}): () => void {
  const target = input.target ?? (typeof document !== 'undefined' ? document : null)
  if (!target) {
    return () => {}
  }
  const handler = (event: Event): void => {
    const keyEvent = event as KeyboardEvent
    if (keyEvent.key !== 'Escape') {
      return
    }
    if (!input.shouldDismiss()) {
      return
    }
    keyEvent.preventDefault()
    keyEvent.stopPropagation()
    input.onDismiss()
    const focusTarget = input.restoreFocusTo
    if (focusTarget) {
      if (typeof focusTarget.focus === 'function') {
        focusTarget.focus()
      }
    }
  }
  target.addEventListener('keydown', handler)
  return () => {
    target.removeEventListener('keydown', handler)
  }
}

/**
 * 滚动停稳后多久再尝试重出预览。
 * 连续滚动会重置；避免停一下又滚时闪层。
 */
export const RECALL_CARD_PREVIEW_SCROLL_REARM_MS = 160

/**
 * 会话区滚动时浏览器偶发 pointerleave，但坐标仍落在卡组内。
 * 此时应忽略 leave，保留 pointerInside 与停稳重武装。
 */
export function shouldIgnoreHoverPreviewPointerLeave(input: {
  group: Element | null
  clientX: number
  clientY: number
  elementFromPoint?: (x: number, y: number) => Element | null
}): boolean {
  if (!input.group) {
    return false
  }
  const hit =
    input.elementFromPoint?.(input.clientX, input.clientY) ??
    (typeof document !== 'undefined'
      ? document.elementFromPoint(input.clientX, input.clientY)
      : null)
  return Boolean(hit && input.group.contains(hit))
}

/**
 * 滚动收起后的「停稳重武装」：指针仍在卡上时，settle 后再走一遍延迟出层。
 * 真正离开由调用方 cancel，不再重武装。
 */
export function createHoverPreviewScrollRearm(options?: {
  settleMs?: number
  schedule?: (fn: () => void, ms: number) => ReturnType<typeof setTimeout>
  cancel?: (id: ReturnType<typeof setTimeout>) => void
}) {
  const settleMs = options?.settleMs ?? RECALL_CARD_PREVIEW_SCROLL_REARM_MS
  const schedule = options?.schedule ?? ((fn, ms) => setTimeout(fn, ms))
  const cancelTimer = options?.cancel ?? ((id: ReturnType<typeof setTimeout>) => clearTimeout(id))

  let timer: ReturnType<typeof setTimeout> | null = null

  function clearTimer(): void {
    if (timer !== null) {
      cancelTimer(timer)
      timer = null
    }
  }

  return {
    /**
     * 每次 scroll 调用：清旧计时；settleMs 无新 scroll 后，
     * 若 shouldRearm() 为真则 onRearm（通常再走 hover delay）。
     */
    noteScroll(shouldRearm: () => boolean, onRearm: () => void): void {
      clearTimer()
      timer = schedule(() => {
        timer = null
        if (shouldRearm()) {
          onRearm()
        }
      }, settleMs)
    },
    /** 指针离开 / 卸载：取消待重武装。 */
    cancel(): void {
      clearTimer()
    }
  }
}

/** 延迟悬停控制器（同一时间只服务一张卡）。 */
export function createHoverPreviewDelayController(options?: {
  delayMs?: number
  now?: () => number
  schedule?: (fn: () => void, ms: number) => ReturnType<typeof setTimeout>
  cancel?: (id: ReturnType<typeof setTimeout>) => void
}) {
  const delayMs = options?.delayMs ?? RECALL_CARD_PREVIEW_HOVER_DELAY_MS
  const schedule = options?.schedule ?? ((fn, ms) => setTimeout(fn, ms))
  const cancel = options?.cancel ?? ((id: ReturnType<typeof setTimeout>) => clearTimeout(id))

  let timer: ReturnType<typeof setTimeout> | null = null
  let activeCardId: string | null = null

  function clearTimer(): void {
    if (timer !== null) {
      cancel(timer)
      timer = null
    }
  }

  return {
    /** 指针进入：delay 后回调 onShow；换卡会取消上一计时。 */
    enter(cardId: string, onShow: () => void): void {
      if (activeCardId === cardId && timer === null) {
        // 已显示同一张：保持
        return
      }
      clearTimer()
      activeCardId = cardId
      timer = schedule(() => {
        timer = null
        onShow()
      }, delayMs)
    },
    /** 指针离开：取消待显示；若已显示由调用方关浮层。 */
    leave(cardId: string): void {
      if (activeCardId !== cardId) {
        return
      }
      clearTimer()
      activeCardId = null
    },
    /** 强制取消（滚动 / 卸载）。 */
    cancelAll(): void {
      clearTimer()
      activeCardId = null
    },
    getActiveCardId(): string | null {
      return activeCardId
    }
  }
}
