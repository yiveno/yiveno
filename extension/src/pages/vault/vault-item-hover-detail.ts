/**
 * Vault 资产卡悬浮详情：延迟出层 / 移出宽限 / 视口定位 / 字段组装。
 * 纯逻辑，便于单测；不拦点击（浮层 pointer-events: none）。
 */

import type { BookmarkVaultIndexNode } from '@/core/memory/bookmark-vault-index'
import { extractDomainFromUrl } from '@/core/memory/payload'
import { formatVaultSavedAt } from '@/infrastructure/i18n/format-vault-saved-at'

/** 悬停多久后出详情卡（避免快速划过闪烁）。 */
export const VAULT_HOVER_DETAIL_SHOW_DELAY_MS = 280

/** 移出后多久才真正收起（短抖动宽限）。 */
export const VAULT_HOVER_DETAIL_LEAVE_GRACE_MS = 120

/** 详情卡目标宽。 */
export const VAULT_HOVER_DETAIL_WIDTH_PX = 360

/** 详情卡与锚点卡片的间距。 */
export const VAULT_HOVER_DETAIL_GAP_PX = 8

/** 与视口边缘的最小间距。 */
export const VAULT_HOVER_DETAIL_EDGE_PADDING_PX = 8

/** 箭头相对锚点左缘的理想偏移。 */
export const VAULT_HOVER_DETAIL_ARROW_INSET_PX = 24

/** 摘录正文展示上限（字面；过长截断 + 省略提示）。 */
export const VAULT_HOVER_EXCERPT_MAX_CHARS = 600

export type VaultHoverDetailPlacement = {
  /**
   * 下方摆放时用 top（position: fixed）。
   * 上方摆放时不设 top，改用 bottom，避免依赖真实卡高。
   */
  top?: number
  /** 上方摆放：相对视口底边的距离（= viewport.height - anchor.top + gap）。 */
  bottom?: number
  left: number
  width: number
  maxHeight: number
  /** 相对锚点卡片：下方系或上方系 */
  side: 'below' | 'above'
  /** 箭头相对详情卡左缘的偏移（随 left 夹紧修正）。 */
  arrowOffsetX: number
}

/** 时间行标签 i18n key（存入于 / 收藏于 / 更新于）。 */
export type VaultHoverTimeLabelKey =
  'vault_hover_label_saved_at' | 'vault_hover_label_bookmarked_at' | 'vault_hover_label_updated_at'

/** 悬浮详情只读字段（空字段在 UI 整行隐藏）。 */
export type VaultHoverDetailFields = {
  kind: 'bookmark' | 'text_excerpt'
  /** 内容主文：摘录全文或书签标题 */
  contentText: string | null
  contentTruncated: boolean
  note: string | null
  /** 有框选裁剪时传 memoryItemId，组件异步拉图；无则 null */
  regionPreviewMemoryItemId: string | null
  /** 摘录出处页标题；书签恒 null */
  sourceTitle: string | null
  domain: string | null
  url: string | null
  folderPath: string | null
  primaryTimeLabelKey: Extract<
    VaultHoverTimeLabelKey,
    'vault_hover_label_saved_at' | 'vault_hover_label_bookmarked_at'
  >
  primaryTimeValue: string | null
  updatedTimeValue: string | null
}

export type VaultHoverDetailSourceInput = {
  kind: 'bookmark' | 'text_excerpt'
  /** 书签标题 */
  title?: string | null
  /** 摘录正文 */
  excerpt?: string | null
  note?: string | null
  url?: string | null
  domain?: string | null
  /** 摘录出处页标题（仅 text_excerpt 使用） */
  sourceTitle?: string | null
  folderPath?: string | null
  /** 存入 / 收藏 ISO */
  savedAtIso?: string | null
  /** 更新 ISO；与存入不同才展示 */
  updatedAtIso?: string | null
  /**
   * 可查框选裁剪的 memoryItemId。
   * 合成书签 / 无 UUID 的条目传 null。
   */
  regionPreviewMemoryItemId?: string | null
  /** chromeOnly 合成书签：不查框选图 */
  chromeOnly?: boolean
}

/** 截断过长正文；保留截断标志供「全文见详情」提示。 */
export function truncateVaultHoverContent(
  text: string,
  maxChars: number = VAULT_HOVER_EXCERPT_MAX_CHARS
): { text: string; truncated: boolean } {
  const trimmed = text.trim()
  if (!trimmed) {
    return { text: '', truncated: false }
  }
  if (trimmed.length <= maxChars) {
    return { text: trimmed, truncated: false }
  }
  return { text: `${trimmed.slice(0, maxChars).trimEnd()}…`, truncated: true }
}

/** 存入与更新是否视为不同（精确到秒即可；同秒不展示更新行）。 */
export function shouldShowVaultHoverUpdatedAt(
  savedAtIso: string | null | undefined,
  updatedAtIso: string | null | undefined
): boolean {
  const saved = savedAtIso?.trim()
  const updated = updatedAtIso?.trim()
  if (!saved || !updated) {
    return false
  }
  const savedMs = Date.parse(saved)
  const updatedMs = Date.parse(updated)
  if (Number.isNaN(savedMs) || Number.isNaN(updatedMs)) {
    return saved !== updated
  }
  return updatedMs !== savedMs
}

/**
 * Chrome 无标题顶层根（映射后 title 常为 unnamedLabel、parentId 为 null）。
 * 不计入文件夹路径（避免「未命名文件夹 / 书签栏」）。
 */
function isChromeInvisibleBookmarkRoot(
  node: Pick<BookmarkVaultIndexNode, 'parentId' | 'kind' | 'title'>,
  unnamedLabel: string
): boolean {
  if (node.kind !== 'folder' || node.parentId !== null) {
    return false
  }
  const title = node.title.trim()
  return title.length === 0 || title === unnamedLabel
}

/**
 * 由书签索引父链现算文件夹路径（如「书签栏 / Study」）。
 * 从叶子的 parent 向上；跳过 Chrome 无标题顶层根；无名真实文件夹用 unnamedLabel。
 * 跳过根后无真实文件夹祖先 → null（整行隐藏）。
 */
export function resolveBookmarkFolderPath(
  nodeById: ReadonlyMap<string, Pick<BookmarkVaultIndexNode, 'parentId' | 'kind' | 'title'>>,
  bookmarkChromeId: string,
  unnamedLabel: string
): string | null {
  const leaf = nodeById.get(bookmarkChromeId)
  if (!leaf || leaf.kind !== 'bookmark') {
    return null
  }
  const parts: string[] = []
  const seen = new Set<string>()
  let parentId = leaf.parentId
  while (parentId && !seen.has(parentId)) {
    seen.add(parentId)
    const parent = nodeById.get(parentId)
    if (!parent || parent.kind !== 'folder') {
      break
    }
    if (!isChromeInvisibleBookmarkRoot(parent, unnamedLabel)) {
      const title = parent.title.trim() || unnamedLabel
      parts.unshift(title)
    }
    parentId = parent.parentId
  }
  return parts.length > 0 ? parts.join(' / ') : null
}

/**
 * 混排/搜索书签行：优先 payload.chromeBookmarkId；缺失或索引无此节点时，
 * 用 memoryItemId 在索引中对齐到叶子 chromeId；仍无则 null。
 */
export function resolveChromeIdForVaultFolderPath(
  nodeById: ReadonlyMap<string, Pick<BookmarkVaultIndexNode, 'kind' | 'memoryItemId'>>,
  input: {
    chromeBookmarkId?: string | null
    memoryItemId?: string | null
  }
): string | null {
  const fromPayload = input.chromeBookmarkId?.trim() || null
  if (fromPayload && nodeById.has(fromPayload)) {
    return fromPayload
  }
  const memoryItemId = input.memoryItemId?.trim() || null
  if (memoryItemId) {
    for (const [chromeId, node] of nodeById) {
      if (node.kind === 'bookmark' && node.memoryItemId === memoryItemId) {
        return chromeId
      }
    }
  }
  return null
}

function resolveDomain(
  url: string | null | undefined,
  domain: string | null | undefined
): string | null {
  const direct = domain?.trim()
  if (direct) {
    return direct
  }
  const rawUrl = url?.trim()
  if (!rawUrl) {
    return null
  }
  try {
    return extractDomainFromUrl(rawUrl)
  } catch {
    return null
  }
}

/** 组装悬浮详情字段；空字段保持 null（UI 整行不渲染）。 */
export function buildVaultHoverDetailFields(
  input: VaultHoverDetailSourceInput
): VaultHoverDetailFields {
  const kind = input.kind
  let contentText: string | null = null
  let contentTruncated = false
  if (kind === 'text_excerpt') {
    const excerpt = input.excerpt?.trim() || ''
    if (excerpt) {
      const clipped = truncateVaultHoverContent(excerpt)
      contentText = clipped.text
      contentTruncated = clipped.truncated
    }
  } else {
    const title = input.title?.trim() || ''
    contentText = title || null
  }

  const note = input.note?.trim() || null
  const url = input.url?.trim() || null
  const domain = resolveDomain(url, input.domain)
  const folderPath = kind === 'bookmark' ? input.folderPath?.trim() || null : null
  const sourceTitle = kind === 'text_excerpt' ? input.sourceTitle?.trim() || null : null

  const savedAtIso = input.savedAtIso?.trim() || null
  const primaryTimeValue = savedAtIso ? formatVaultSavedAt(savedAtIso) || null : null
  const primaryTimeLabelKey =
    kind === 'bookmark' ? 'vault_hover_label_bookmarked_at' : 'vault_hover_label_saved_at'

  const showUpdated = shouldShowVaultHoverUpdatedAt(savedAtIso, input.updatedAtIso)
  const updatedTimeValue =
    showUpdated && input.updatedAtIso ? formatVaultSavedAt(input.updatedAtIso.trim()) || null : null

  const canPreviewRegion =
    kind === 'text_excerpt' &&
    input.chromeOnly !== true &&
    Boolean(input.regionPreviewMemoryItemId?.trim())

  return {
    kind,
    contentText,
    contentTruncated,
    note,
    regionPreviewMemoryItemId: canPreviewRegion
      ? (input.regionPreviewMemoryItemId?.trim() ?? null)
      : null,
    sourceTitle,
    domain,
    url,
    folderPath,
    primaryTimeLabelKey,
    primaryTimeValue,
    updatedTimeValue
  }
}

/**
 * 视口内相对锚点矩形摆放详情卡（position: fixed）。
 * 默认锚点下方、left 对齐锚点左缘后夹紧；下方不够且上方更大时翻到上方（用 bottom 定位）。
 */
export function placeVaultHoverDetailCard(input: {
  viewport: Pick<DOMRect, 'top' | 'left' | 'right' | 'bottom' | 'width' | 'height'>
  /** 触发行 / 卡片的 getBoundingClientRect */
  anchor: Pick<DOMRect, 'left' | 'top' | 'right' | 'bottom' | 'width' | 'height'>
  cardWidth?: number
  cardHeightEstimate?: number
}): VaultHoverDetailPlacement {
  const pad = VAULT_HOVER_DETAIL_EDGE_PADDING_PX
  const gap = VAULT_HOVER_DETAIL_GAP_PX
  const estimate = input.cardHeightEstimate ?? 280
  const viewport = input.viewport
  const anchor = input.anchor

  const width = Math.min(
    input.cardWidth ?? VAULT_HOVER_DETAIL_WIDTH_PX,
    Math.max(120, viewport.width - pad * 2)
  )

  const spaceBelow = viewport.bottom - anchor.bottom - gap
  const spaceAbove = anchor.top - viewport.top - gap
  const side: 'below' | 'above' =
    spaceBelow < estimate && spaceAbove > spaceBelow ? 'above' : 'below'

  const minLeft = viewport.left + pad
  const maxLeft = viewport.right - width - pad
  const left = Math.min(Math.max(anchor.left, minLeft), Math.max(minLeft, maxLeft))

  const idealArrowX = anchor.left + VAULT_HOVER_DETAIL_ARROW_INSET_PX
  const arrowOffsetX = Math.min(Math.max(idealArrowX - left, pad), Math.max(pad, width - pad))

  if (side === 'below') {
    const top = anchor.bottom + gap
    return {
      top,
      left,
      width,
      maxHeight: Math.max(96, viewport.bottom - top - pad),
      side,
      arrowOffsetX
    }
  }

  return {
    bottom: viewport.height - anchor.top + gap,
    left,
    width,
    maxHeight: Math.max(96, spaceAbove - pad),
    side,
    arrowOffsetX
  }
}

type TimerHandle = ReturnType<typeof setTimeout>

/**
 * 延迟显示 + 移出宽限控制器（同一时间只服务一张卡）。
 * leave 后 graceMs 内再 enter 同卡 → 保持显示 / 续上待显示，不闪烁。
 */
export function createVaultHoverDetailController(options?: {
  showDelayMs?: number
  leaveGraceMs?: number
  schedule?: (fn: () => void, ms: number) => TimerHandle
  cancel?: (id: TimerHandle) => void
}) {
  const showDelayMs = options?.showDelayMs ?? VAULT_HOVER_DETAIL_SHOW_DELAY_MS
  const leaveGraceMs = options?.leaveGraceMs ?? VAULT_HOVER_DETAIL_LEAVE_GRACE_MS
  const schedule = options?.schedule ?? ((fn, ms) => setTimeout(fn, ms))
  const cancelTimer = options?.cancel ?? ((id: TimerHandle) => clearTimeout(id))

  let showTimer: TimerHandle | null = null
  let leaveTimer: TimerHandle | null = null
  let activeCardId: string | null = null
  let visibleCardId: string | null = null

  function clearShowTimer(): void {
    if (showTimer !== null) {
      cancelTimer(showTimer)
      showTimer = null
    }
  }

  function clearLeaveTimer(): void {
    if (leaveTimer !== null) {
      cancelTimer(leaveTimer)
      leaveTimer = null
    }
  }

  return {
    /**
     * 指针进入 / 键盘聚焦：首次 delay 后 onShow；
     * 已有其它卡 visible 时换卡立即 onShow（不重走 delay）。
     */
    enter(cardId: string, onShow: () => void): void {
      clearLeaveTimer()
      if (visibleCardId === cardId && showTimer === null) {
        activeCardId = cardId
        return
      }
      if (activeCardId === cardId && showTimer !== null) {
        return
      }
      clearShowTimer()
      activeCardId = cardId
      // 换卡直切：当前已有其它卡可见 → 立即切换内容，避免 280ms 空白闪烁
      if (visibleCardId !== null && visibleCardId !== cardId) {
        visibleCardId = cardId
        onShow()
        return
      }
      showTimer = schedule(() => {
        showTimer = null
        visibleCardId = cardId
        onShow()
      }, showDelayMs)
    },
    /** 指针离开 / 失焦：取消待显示；已显示则 grace 后 onHide。 */
    leave(cardId: string, onHide: () => void): void {
      if (activeCardId !== cardId && visibleCardId !== cardId) {
        return
      }
      clearShowTimer()
      clearLeaveTimer()
      leaveTimer = schedule(() => {
        leaveTimer = null
        if (activeCardId === cardId) {
          activeCardId = null
        }
        if (visibleCardId === cardId) {
          visibleCardId = null
          onHide()
        }
      }, leaveGraceMs)
    },
    /** 强制取消（滚动 / 卸载 / 导出模式）。 */
    cancelAll(onHide?: () => void): void {
      clearShowTimer()
      clearLeaveTimer()
      const wasVisible = visibleCardId !== null
      activeCardId = null
      visibleCardId = null
      if (wasVisible) {
        onHide?.()
      }
    },
    getActiveCardId(): string | null {
      return activeCardId
    },
    getVisibleCardId(): string | null {
      return visibleCardId
    }
  }
}

/** 滚动根：Vault 列表容器。 */
export function resolveVaultHoverDetailScrollRoot(from: Element | null): HTMLElement | null {
  if (!from) {
    return null
  }
  return (
    (from.closest('.excerpt-vault-scroll') as HTMLElement | null) ??
    (from.closest('.bookmark-tree-scroll') as HTMLElement | null)
  )
}

/** 绑定滚动即收起。 */
export function bindVaultHoverDetailScrollDismiss(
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
