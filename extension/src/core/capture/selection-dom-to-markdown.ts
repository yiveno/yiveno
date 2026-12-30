/**
 * 选区 DOM → Markdown（含图片媒体引用）。
 * 划词 / 框选 / 页内选区读取共用；禁止站点或容器类名特判。
 *
 * 不变量：选区相交 img（含 picture/figure 内）时，结果须含 `![…](…)` 引用或缺失哨兵 URL，禁止静默丢图。
 */

/** 取不到真实图片地址时写入的哨兵（详情走不安全协议缺失明示）。 */
export const SELECTION_MISSING_IMAGE_URL = 'about:invalid#yiveno-missing-image' as const

/** figcaption / alt 用作 Markdown alt 的上限（过长不当图注）。 */
const MEANINGFUL_ALT_MAX_LENGTH = 120 as const

const BLOCK_TAGS = new Set([
  'P',
  'DIV',
  'SECTION',
  'ARTICLE',
  'HEADER',
  'FOOTER',
  'MAIN',
  'ASIDE',
  'BLOCKQUOTE',
  'LI',
  'DT',
  'DD',
  'H1',
  'H2',
  'H3',
  'H4',
  'H5',
  'H6',
  'TR',
  'CAPTION',
  'FIGURE',
  'FIGCAPTION',
  'PRE',
  'TABLE',
  'THEAD',
  'TBODY',
  'TFOOT'
])

const SKIP_TAGS = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE', 'SVG', 'IFRAME', 'OBJECT'])

/**
 * 从 img 解析绝对图片地址。
 * 优先属性字面量 + 页面 base（避免 IDL `.src` 绑到错误 document URL）；
 * currentSrc 仅在已是 http(s) 绝对地址时作为 srcset 实选补充。
 * 仅接受 http(s)；其它协议或解析失败返回 null（调用方写缺失哨兵）。
 */
export function resolveHtmlImageUrl(
  img: Pick<HTMLImageElement, 'currentSrc' | 'srcset' | 'getAttribute'>,
  baseHref: string
): string | null {
  const candidates: string[] = []
  const srcAttr = (img.getAttribute('src') ?? '').trim()
  if (srcAttr) {
    candidates.push(srcAttr)
  }
  const srcset = (img.getAttribute('srcset') ?? '').trim()
  if (srcset) {
    const first = srcset.split(',')[0]?.trim().split(/\s+/)[0]?.trim()
    if (first) {
      candidates.push(first)
    }
  }
  for (const attr of [
    'data-src',
    'data-lazy-src',
    'data-original',
    'data-actualsrc',
    'data-url'
  ] as const) {
    const value = (img.getAttribute(attr) ?? '').trim()
    if (value) {
      candidates.push(value)
    }
  }
  const currentSrc = typeof img.currentSrc === 'string' ? img.currentSrc.trim() : ''
  if (/^https?:\/\//i.test(currentSrc)) {
    candidates.push(currentSrc)
  }

  for (const raw of candidates) {
    const absolute = toAbsoluteHttpUrl(raw, baseHref)
    if (absolute) {
      return absolute
    }
  }
  return null
}

/** 将相对/绝对候选解析为 http(s) 绝对地址；失败返回 null。 */
export function toAbsoluteHttpUrl(raw: string, baseHref: string): string | null {
  const trimmed = raw.trim()
  if (!trimmed || trimmed.startsWith('data:') || trimmed.startsWith('blob:')) {
    return null
  }
  const parsed = URL.parse(trimmed, baseHref || undefined)
  if (!parsed) {
    return null
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return null
  }
  return parsed.href
}

/**
 * 有意义 alt：非空、非纯装饰空白，且不超过上限。
 * 过长 figcaption 不当作 alt（详情图注口径：有意义 alt 才作图注）。
 */
export function pickMeaningfulImageAlt(
  altAttr: string | null | undefined,
  figcaptionText?: string | null
): string {
  const fromAlt = collapseWs(altAttr ?? '')
  if (fromAlt && fromAlt.length <= MEANINGFUL_ALT_MAX_LENGTH) {
    return fromAlt
  }
  const fromCaption = collapseWs(figcaptionText ?? '')
  if (fromCaption && fromCaption.length <= MEANINGFUL_ALT_MAX_LENGTH) {
    return fromCaption
  }
  return ''
}

/**
 * 将 Range 序列化为 Markdown（图片保留为语法图）。
 * 纯文本选区结果应与 `range.toString()` 在空白折叠后语义一致（可含段落换行）。
 */
export function serializeRangeToMarkdown(range: Range, baseHref: string): string {
  const fragment = range.cloneContents()
  return finalizeMarkdown(serializeNodeList(fragment.childNodes, baseHref, { inFigure: false }))
}

/**
 * 将已挂载子树（如测试用容器）序列化为 Markdown。
 */
export function serializeRootToMarkdown(root: ParentNode, baseHref: string): string {
  return finalizeMarkdown(serializeNodeList(root.childNodes, baseHref, { inFigure: false }))
}

type WalkCtx = { inFigure: boolean }

function serializeNodeList(
  nodes: NodeListOf<ChildNode> | ChildNode[],
  baseHref: string,
  ctx: WalkCtx
): string {
  let out = ''
  const list = Array.from(nodes)
  for (const node of list) {
    out += serializeNode(node, baseHref, ctx)
  }
  return out
}

function serializeNode(node: Node, baseHref: string, ctx: WalkCtx): string {
  if (node.nodeType === Node.TEXT_NODE) {
    return node.nodeValue ?? ''
  }
  if (node.nodeType !== Node.ELEMENT_NODE) {
    return ''
  }
  const el = node as Element
  const tag = el.tagName.toUpperCase()

  if (SKIP_TAGS.has(tag)) {
    return ''
  }
  if (tag === 'BR') {
    return '\n'
  }

  if (tag === 'IMG') {
    return serializeImg(el as HTMLImageElement, baseHref, findFigcaptionText(el))
  }

  if (tag === 'PICTURE') {
    const img = el.querySelector('img')
    if (img instanceof HTMLImageElement) {
      return serializeImg(img, baseHref, findFigcaptionText(el))
    }
    return ''
  }

  if (tag === 'FIGURE') {
    const caption = el.querySelector('figcaption')
    const captionText = caption ? collapseWs(caption.textContent ?? '') : ''
    const imgCandidate =
      el.querySelector(':scope > img') ??
      el.querySelector(':scope > picture img') ??
      el.querySelector('img')
    const img = imgCandidate instanceof HTMLImageElement ? imgCandidate : null
    let body = ''
    if (img) {
      body += serializeImg(img, baseHref, captionText)
      // 有图时 figcaption 只作 alt，不再落正文；其余子节点照常
      for (const child of Array.from(el.childNodes)) {
        if (child === img) {
          continue
        }
        if (child.nodeType === Node.ELEMENT_NODE) {
          const childEl = child as Element
          const childTag = childEl.tagName.toUpperCase()
          if (childTag === 'FIGCAPTION' || childTag === 'IMG' || childTag === 'PICTURE') {
            continue
          }
        }
        body += serializeNode(child, baseHref, { inFigure: true })
      }
    } else {
      // 无图 figure（例如选区只含 figcaption）：按普通块输出文本，不造假图
      body += serializeNodeList(el.childNodes, baseHref, { inFigure: false })
    }
    return ensureBlockBreak(body)
  }

  if (tag === 'FIGCAPTION') {
    // figure 路径已吸收；孤立 figcaption（选区只含图注）按普通文本
    if (ctx.inFigure) {
      return ''
    }
    return serializeNodeList(el.childNodes, baseHref, ctx)
  }

  if (tag === 'A') {
    // 链接内若仅包图片：外层由详情投影处理；此处仍输出图片语法，链接文案旁路
    const inner = serializeNodeList(el.childNodes, baseHref, ctx)
    return inner
  }

  // H1–H6 → ATX `#` 标题（非 setext / 其它语法）；富文本粘贴同走本序列化
  const headingLevel = headingLevelFromTag(tag)
  if (headingLevel != null) {
    const text = collapseWs(serializeNodeList(el.childNodes, baseHref, ctx))
    if (!text) {
      return ''
    }
    return ensureBlockBreak(`${'#'.repeat(headingLevel)} ${text}`)
  }

  const inner = serializeNodeList(el.childNodes, baseHref, ctx)
  if (BLOCK_TAGS.has(tag)) {
    return ensureBlockBreak(inner)
  }
  return inner
}

/** `H1`…`H6` → 1…6；其它标签 null。 */
function headingLevelFromTag(tag: string): 1 | 2 | 3 | 4 | 5 | 6 | null {
  switch (tag) {
    case 'H1':
      return 1
    case 'H2':
      return 2
    case 'H3':
      return 3
    case 'H4':
      return 4
    case 'H5':
      return 5
    case 'H6':
      return 6
    default:
      return null
  }
}

function serializeImg(img: HTMLImageElement, baseHref: string, figcaptionText?: string): string {
  const alt = pickMeaningfulImageAlt(img.getAttribute('alt'), figcaptionText)
  const resolved = resolveHtmlImageUrl(img, baseHref)
  const href = resolved ?? SELECTION_MISSING_IMAGE_URL
  const escapedAlt = escapeMarkdownAlt(alt)
  return `![${escapedAlt}](${href})`
}

function findFigcaptionText(from: Element): string {
  const figure = from.closest('figure')
  if (!figure) {
    return ''
  }
  const caption = figure.querySelector('figcaption')
  return caption ? collapseWs(caption.textContent ?? '') : ''
}

function escapeMarkdownAlt(alt: string): string {
  return alt.replace(/\[/g, '\\[').replace(/\]/g, '\\]')
}

function collapseWs(value: string): string {
  return value.replace(/\s+/g, ' ').trim()
}

function ensureBlockBreak(inner: string): string {
  const trimmed = inner.replace(/^\n+/, '').replace(/\n+$/, '')
  if (!trimmed) {
    return ''
  }
  return `\n\n${trimmed}\n\n`
}

function finalizeMarkdown(raw: string): string {
  return raw
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}
