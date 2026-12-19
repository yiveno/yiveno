/**
 * 框选文本提取纯函数：片段重叠判定、阅读序连接、上下文邻节点选取。
 * DOM 遍历在 content 侧；本模块只消费矩形与文本候选。
 */

/** 轴对齐矩形（ClientRect / getBoundingClientRect 兼容）。 */
export type RegionClientRect = {
  left: number
  top: number
  width: number
  height: number
}

/** 框选目标（CSS viewport：x/y/width/height）。 */
export type RegionCaptureBox = {
  x: number
  y: number
  width: number
  height: number
}

/** 文本节点候选：多行片段矩形 + 折叠后的节点文本。 */
export type RegionTextNodeCandidate = {
  /** 文档序（越小越靠前） */
  documentOrder: number
  /** 节点内空白已折叠为单空格的文本 */
  text: string
  /** Range.getClientRects() 行片段 */
  fragments: readonly RegionClientRect[]
}

/** 入选后的排序单元（按阅读序连接）。 */
export type RegionSelectedTextUnit = {
  text: string
  top: number
  left: number
  /** 用于同行判定；缺省用片段高度 */
  lineHeight: number
  documentOrder: number
}

/** 图片候选（框选相交时写入 Markdown 媒体引用，禁止只留 alt 丢图）。 */
export type RegionImageAltCandidate = {
  alt: string
  rect: RegionClientRect
  /**
   * 已解析的绝对 http(s) 地址；取不到时由调用方填缺失哨兵。
   * 写入 selectedText 为 `![alt](imageUrl)`。
   */
  imageUrl: string
}

export type RegionExtractionResult = {
  selectedText: string
  /** 文档序中第一个入选文本节点之前最近的非空文本 */
  contextBefore?: string
  /** 文档序中最后一个入选文本节点之后最近的非空文本 */
  contextAfter?: string
}

const TEXT_FRAGMENT_OVERLAP_RATIO = 0.4
const IMAGE_ALT_OVERLAP_RATIO = 0.5
const SAME_LINE_TOP_RATIO = 0.6

function rectArea(rect: RegionClientRect): number {
  return Math.max(0, rect.width) * Math.max(0, rect.height)
}

function overlapArea(a: RegionClientRect, b: RegionClientRect): number {
  const left = Math.max(a.left, b.left)
  const top = Math.max(a.top, b.top)
  const right = Math.min(a.left + a.width, b.left + b.width)
  const bottom = Math.min(a.top + a.height, b.top + b.height)
  const width = right - left
  const height = bottom - top
  if (width <= 0 || height <= 0) {
    return 0
  }
  return width * height
}

function boxToClientRect(box: RegionCaptureBox): RegionClientRect {
  return { left: box.x, top: box.y, width: box.width, height: box.height }
}

/** 片段与框重叠面积 / 片段面积 ≥ ratio。 */
export function fragmentOverlapRatio(fragment: RegionClientRect, region: RegionCaptureBox): number {
  const area = rectArea(fragment)
  if (area <= 0) {
    return 0
  }
  return overlapArea(fragment, boxToClientRect(region)) / area
}

/** 片段中心是否落在框内（含边界）。 */
export function fragmentCenterInRegion(
  fragment: RegionClientRect,
  region: RegionCaptureBox
): boolean {
  const cx = fragment.left + fragment.width / 2
  const cy = fragment.top + fragment.height / 2
  return (
    cx >= region.x &&
    cx <= region.x + region.width &&
    cy >= region.y &&
    cy <= region.y + region.height
  )
}

/**
 * 文本片段是否命中框：重叠 ≥40% 或中心落在框内。
 */
export function shouldIncludeTextFragment(
  fragment: RegionClientRect,
  region: RegionCaptureBox,
  overlapRatio = TEXT_FRAGMENT_OVERLAP_RATIO
): boolean {
  if (fragmentOverlapRatio(fragment, region) >= overlapRatio) {
    return true
  }
  return fragmentCenterInRegion(fragment, region)
}

/**
 * 节点任一片段命中 → 整节点文本入选。
 */
export function shouldIncludeTextNode(
  fragments: readonly RegionClientRect[],
  region: RegionCaptureBox
): boolean {
  return fragments.some(fragment => shouldIncludeTextFragment(fragment, region))
}

/**
 * img 是否与框相交到可入库：元素矩形与框重叠 ≥50%（不再要求 alt 非空——空 alt 仍须保留媒体引用）。
 * `alt` 参数保留以兼容旧调用；仅几何判定。
 */
export function shouldIncludeImageAlt(
  elementRect: RegionClientRect,
  region: RegionCaptureBox,
  _alt?: string,
  overlapRatio = IMAGE_ALT_OVERLAP_RATIO
): boolean {
  const area = rectArea(elementRect)
  if (area <= 0) {
    return false
  }
  return overlapArea(elementRect, boxToClientRect(region)) / area >= overlapRatio
}

/** 节点内空白折叠为单空格并 trim。 */
export function collapseNodeWhitespace(text: string): string {
  return text.replace(/\s+/g, ' ').trim()
}

/**
 * 按（top、left）阅读序排序；同行（top 差 < 行高 60%）空格连接，否则换行。
 */
export function joinSelectedTextUnits(units: readonly RegionSelectedTextUnit[]): string {
  if (units.length === 0) {
    return ''
  }
  const sorted = units.slice().sort((a, b) => {
    if (a.top !== b.top) {
      return a.top - b.top
    }
    if (a.left !== b.left) {
      return a.left - b.left
    }
    return a.documentOrder - b.documentOrder
  })

  let result = sorted[0]!.text
  for (let i = 1; i < sorted.length; i += 1) {
    const prev = sorted[i - 1]!
    const curr = sorted[i]!
    const lineHeight = Math.max(prev.lineHeight, curr.lineHeight, 1)
    const sameLine = Math.abs(curr.top - prev.top) < lineHeight * SAME_LINE_TOP_RATIO
    result += sameLine ? ` ${curr.text}` : `\n${curr.text}`
  }
  return result
}

/**
 * 从文本节点 + 图片 alt 候选中提取框内文本与上下文。
 * 调用方须先 normalizeTextExcerptSelection。
 */
export function extractRegionText(input: {
  region: RegionCaptureBox
  textNodes: readonly RegionTextNodeCandidate[]
  /** 文档序排列的全部非空文本节点（含未入选），用于 contextBefore/After */
  documentTextNodes: readonly { documentOrder: number; text: string }[]
  images?: readonly RegionImageAltCandidate[]
}): RegionExtractionResult | null {
  const selectedUnits: RegionSelectedTextUnit[] = []
  const selectedOrders: number[] = []

  for (const node of input.textNodes) {
    if (!node.text || !shouldIncludeTextNode(node.fragments, input.region)) {
      continue
    }
    const primary =
      node.fragments.find(f => shouldIncludeTextFragment(f, input.region)) ?? node.fragments[0]
    if (!primary) {
      continue
    }
    selectedUnits.push({
      text: node.text,
      top: primary.top,
      left: primary.left,
      lineHeight: Math.max(1, primary.height),
      documentOrder: node.documentOrder
    })
    selectedOrders.push(node.documentOrder)
  }

  for (const image of input.images ?? []) {
    if (!shouldIncludeImageAlt(image.rect, input.region)) {
      continue
    }
    const imageUrl = image.imageUrl.trim()
    if (!imageUrl) {
      continue
    }
    const alt = collapseNodeWhitespace(image.alt)
    const escapedAlt = alt.replace(/\[/g, '\\[').replace(/\]/g, '\\]')
    // 图片文档序：用 top/left 参与阅读序；order 取极大值段避免抢文本节点上下文
    selectedUnits.push({
      text: `![${escapedAlt}](${imageUrl})`,
      top: image.rect.top,
      left: image.rect.left,
      lineHeight: Math.max(1, image.rect.height),
      documentOrder: Number.MAX_SAFE_INTEGER
    })
  }

  const selectedText = joinSelectedTextUnits(selectedUnits)
  if (!selectedText) {
    return null
  }

  let contextBefore: string | undefined
  let contextAfter: string | undefined
  if (selectedOrders.length > 0) {
    const firstOrder = Math.min(...selectedOrders)
    const lastOrder = Math.max(...selectedOrders)
    const before = input.documentTextNodes
      .filter(n => n.documentOrder < firstOrder && n.text.trim())
      .at(-1)
    const after = input.documentTextNodes.find(n => n.documentOrder > lastOrder && n.text.trim())
    if (before) {
      contextBefore = before.text
    }
    if (after) {
      contextAfter = after.text
    }
  }

  return {
    selectedText,
    ...(contextBefore !== undefined ? { contextBefore } : {}),
    ...(contextAfter !== undefined ? { contextAfter } : {})
  }
}
