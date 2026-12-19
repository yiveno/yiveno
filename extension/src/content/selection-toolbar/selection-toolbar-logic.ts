import type {
  SelectionToolbarActionConfig,
  SelectionToolbarActionId
} from '@/core/settings/selection-toolbar-actions'

/** mouseup 后延迟展示，避开 Chrome / 站点自带选区条的短暂空选区。 */
export const SELECTION_TOOLBAR_SHOW_DELAY_MS = 120

/**
 * 双击/三击后判定「是否有拖动扩展选区」的欧氏距离阈值（px）。
 * 小于此值视为点选抑制；≥ 此值视为 dblclick-drag 放行。
 */
export const SELECTION_DRAG_THRESHOLD_PX = 4

/** 划词唤起菜单的手势来源（探针闭集；不含框选确认层）。 */
export type SelectionGestureSource =
  | 'drag' // 普通拖选 / 证据不足放行
  | 'dblclick-drag' // 双击后拖动扩展选区
  | 'dblclick-suppressed' // 双击/三击无位移 → 抑制菜单
  | 'keyboard' // 键盘选区唤出

/**
 * 按 mousedown detail 与按下→松开位移分类手势。
 * - detail null / <2 → drag（含无 mousedown 记录的 mouseup）
 * - detail≥2 但缺 down 坐标 → drag（证据不足不抑制）
 * - detail≥2 且距离 < 4 → dblclick-suppressed
 * - detail≥2 且距离 ≥ 4 → dblclick-drag
 */
export function classifySelectionGesture(input: {
  detail: number | null
  downX: number | null
  downY: number | null
  upX: number
  upY: number
}): SelectionGestureSource {
  if (input.detail === null || input.detail < 2) {
    return 'drag'
  }
  if (input.downX === null || input.downY === null) {
    return 'drag'
  }
  const dx = input.upX - input.downX
  const dy = input.upY - input.downY
  const distance = Math.sqrt(dx * dx + dy * dy)
  if (distance < SELECTION_DRAG_THRESHOLD_PX) {
    return 'dblclick-suppressed'
  }
  return 'dblclick-drag'
}

/**
 * 选区长度分桶（trim 后；空串归 1-4，调用方本就只在有选区时报）。
 * 仅作探针聚合键，不作展示门槛。
 */
export function selectionLengthBucket(selectedText: string): '1-4' | '5-12' | '13-40' | '41+' {
  const len = selectedText.trim().length
  if (len <= 4) {
    return '1-4'
  }
  if (len <= 12) {
    return '5-12'
  }
  if (len <= 40) {
    return '13-40'
  }
  return '41+'
}

/** 划词浮层定位与可见性纯函数（无 DOM 依赖）。 */

export interface SelectionToolbarAnchor {
  top: number
  left: number
}

/** 划选浮层可见渲染槽：动作或分隔线（隐藏动作不进列表、不占位）。 */
export type SelectionToolbarRenderSlot =
  { kind: 'action'; id: SelectionToolbarActionId } | { kind: 'divider' }

/**
 * 按配置动作有序表生成可见渲染槽。
 * - 三动作均可隐藏可换位；仅 `visible` 进入，顺序跟配置
 * - find：配置可见且 `findVisible`（GS 页强制藏）才进槽；不另插固定位
 * - 全取消 → 空槽（调用方整条不出现）
 * - 相邻可见动作之间插 divider
 */
export function buildSelectionToolbarRenderSlots(input: {
  actions: readonly Pick<SelectionToolbarActionConfig, 'id' | 'visible'>[]
  findVisible: boolean
}): SelectionToolbarRenderSlot[] {
  const actionIds: SelectionToolbarActionId[] = []
  for (const action of input.actions) {
    if (!action.visible) {
      continue
    }
    if (action.id === 'find' && !input.findVisible) {
      continue
    }
    actionIds.push(action.id)
  }

  const slots: SelectionToolbarRenderSlot[] = []
  for (let i = 0; i < actionIds.length; i += 1) {
    if (i > 0) {
      slots.push({ kind: 'divider' })
    }
    slots.push({ kind: 'action', id: actionIds[i]! })
  }
  return slots
}

/**
 * 浮层与锚点的竖直间距（= design token `--space-xs`）。
 * 鼠标锚定与选区锚定共用，避免遮住释放点 / 选区首行。
 */
export const SELECTION_TOOLBAR_ANCHOR_GAP_PX = 8

/**
 * 根据选区矩形计算浮层位置（viewport 坐标，供 fixed 定位）。
 * - 有 `pointer`（mouseup 释放点）：锚到指针附近；优先放在指针上方，避免压住选区首行。
 * - 无 `pointer`（键盘选区等）：回落选区矩形中心锚定（旧行为）。
 * 可选 viewportWidth / viewportHeight / toolbarWidth：按实测宽度钳制中心点，防右/底溢出。
 * 缺省时行为与旧版一致（仅左侧 Math.max(8, centerX)）。
 * 注意：CSS `.shell` 使用 `translateX(-50%)`，返回的 `left` 为浮层水平中心。
 */
export function computeSelectionToolbarAnchor(
  rect: {
    top: number
    left: number
    width: number
    height: number
  },
  options: {
    estimatedHeight?: number
    viewportWidth?: number
    viewportHeight?: number
    toolbarWidth?: number
    /** mouseup 视口坐标；缺省则按选区矩形锚定 */
    pointer?: { x: number; y: number }
  } = {}
): SelectionToolbarAnchor {
  const toolbarOffset = SELECTION_TOOLBAR_ANCHOR_GAP_PX
  const estimatedToolbarHeight = options.estimatedHeight ?? 36
  const pointer = options.pointer

  // 鼠标锚：零高矩形落在释放点；键盘/无指针：用选区矩形（优先上方，不挡首行）
  const anchorTop = pointer ? pointer.y : rect.top
  const anchorHeight = pointer ? 0 : rect.height
  const centerX = pointer ? pointer.x : rect.left + rect.width / 2

  const topAbove = anchorTop - estimatedToolbarHeight - toolbarOffset
  const topBelow = anchorTop + anchorHeight + toolbarOffset

  let top: number
  if (options.viewportHeight !== undefined) {
    const viewportHeight = options.viewportHeight
    if (topAbove >= 8) {
      top = topAbove
    } else if (topBelow + estimatedToolbarHeight <= viewportHeight - 8) {
      top = topBelow
    } else {
      top = Math.max(8, viewportHeight - estimatedToolbarHeight - 8)
    }
  } else {
    top = topAbove >= 8 ? topAbove : topBelow
  }

  const width = options.toolbarWidth ?? 320
  let left: number
  if (options.viewportWidth !== undefined) {
    const viewportWidth = options.viewportWidth
    if (width >= viewportWidth - 16) {
      left = viewportWidth / 2
    } else {
      const minLeft = width / 2 + 8
      const maxLeft = viewportWidth - width / 2 - 8
      left = Math.min(Math.max(centerX, minLeft), maxLeft)
    }
  } else {
    left = Math.max(8, centerX)
  }

  return { top, left }
}

/** 选区文本是否值得展示浮层。 */
export function shouldShowSelectionToolbar(input: {
  enabled: boolean
  selectedText: string
  isSavablePage: boolean
}): boolean {
  if (!input.enabled || !input.isSavablePage) {
    return false
  }
  return input.selectedText.trim().length > 0
}

/**
 * selectionchange 时是否应评估展示（键盘选区唤出）。
 * 鼠标拖拽中途不评估；只认 1000ms 内的选区类按键（防程序化选区 / contenteditable 打字误弹）。
 */
export function shouldEvaluateSelectionOnChange(input: {
  mouseDown: boolean
  msSinceSelectionKeyDown: number | null
  enabled: boolean
  selectedText: string
  isSavablePage: boolean
}): boolean {
  if (input.mouseDown) {
    return false
  }
  if (input.msSinceSelectionKeyDown === null || input.msSinceSelectionKeyDown > 1000) {
    return false
  }
  return shouldShowSelectionToolbar({
    enabled: input.enabled,
    selectedText: input.selectedText,
    isSavablePage: input.isSavablePage
  })
}

/**
 * selectionchange 空选区时是否应立刻收起浮层。
 * mouseup 后 120ms 内许多页面 / Chrome 自带选区条会短暂清选区；
 * 若此时 hide，会取消已排程弹出并清掉快照，表现为「开关开着也不出菜单」。
 */
export function shouldHideToolbarOnEmptySelection(input: {
  /** 是否已排程延迟展示 */
  showTimerPending: boolean
  /** 是否仍有 mouseup 时留下的选区快照 */
  hasPendingCapture: boolean
  /** 浮层是否已在展示 */
  toolbarVisible: boolean
}): boolean {
  if (input.showTimerPending) {
    return false
  }
  if (input.hasPendingCapture && input.toolbarVisible) {
    return false
  }
  return true
}

/** 附注草稿：非空 trim 才应 stash。 */
export function shouldStashNoteDraft(noteText: string): boolean {
  return noteText.trim().length > 0
}

/**
 * 拼接工具条 aria-label：中文 locale 用中文句号，其余用英文句点+空格。
 * 禁止中文文案用英文 `.` 硬拼。
 */
export function joinToolbarAriaLabels(labels: readonly string[], locale: string): string {
  const parts = labels.map(part => part.trim()).filter(part => part.length > 0)
  if (parts.length === 0) {
    return ''
  }
  const normalized = locale.trim().toLowerCase().replace(/_/g, '-')
  const isZh = normalized === 'zh' || normalized.startsWith('zh-')
  return parts.join(isZh ? '。' : '. ')
}

/**
 * 草稿与当前选区是否匹配。
 * 匹配则返回草稿正文；否则 null（属另一段选区，应丢弃）。
 */
export function matchNoteDraft(
  draft: { selectedText: string; note: string } | null,
  selectedText: string
): string | null {
  if (!draft) {
    return null
  }
  if (draft.selectedText !== selectedText) {
    return null
  }
  return draft.note
}

/**
 * 按滚动差值把快照锚点换算到当前 viewport。
 * 完全出视口时返回 null（调用方应收起附注面板并保留草稿）。
 */
export function resolveScrolledSelectionAnchor(input: {
  snapshotRect: SelectionAnchorRect
  snapshotScroll: { x: number; y: number }
  currentScroll: { x: number; y: number }
  viewportWidth: number
  viewportHeight: number
}): SelectionAnchorRect | null {
  const left = input.snapshotRect.left + input.snapshotScroll.x - input.currentScroll.x
  const top = input.snapshotRect.top + input.snapshotScroll.y - input.currentScroll.y
  const right = left + input.snapshotRect.width
  const bottom = top + input.snapshotRect.height

  if (bottom < 0 || top > input.viewportHeight || right < 0 || left > input.viewportWidth) {
    return null
  }

  return {
    top,
    left,
    width: input.snapshotRect.width,
    height: input.snapshotRect.height
  }
}

/** 选区锚点矩形（viewport 坐标）；无有效矩形时返回 null。 */
export interface SelectionAnchorRect {
  top: number
  left: number
  width: number
  height: number
}

/**
 * 从 Range 解析锚点矩形。
 * 部分 CJK / 跨行选区 `getBoundingClientRect()` 可能为 0，回退 `getClientRects` 合并。
 */
export function resolveSelectionAnchorRect(range: {
  getBoundingClientRect: () => DOMRect
  getClientRects: () => DOMRectList | readonly DOMRect[]
}): SelectionAnchorRect | null {
  const primary = range.getBoundingClientRect()
  if (primary.width > 0 || primary.height > 0) {
    return {
      top: primary.top,
      left: primary.left,
      width: primary.width,
      height: primary.height
    }
  }

  const clientRects = range.getClientRects()
  if (clientRects.length === 0) {
    return null
  }

  let top = Infinity
  let left = Infinity
  let right = -Infinity
  let bottom = -Infinity

  for (const rect of clientRects) {
    if (rect.width === 0 && rect.height === 0) {
      continue
    }
    top = Math.min(top, rect.top)
    left = Math.min(left, rect.left)
    right = Math.max(right, rect.right)
    bottom = Math.max(bottom, rect.bottom)
  }

  if (!Number.isFinite(top) || right <= left || bottom <= top) {
    return null
  }

  return {
    top,
    left,
    width: right - left,
    height: bottom - top
  }
}
