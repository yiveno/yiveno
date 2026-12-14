/**
 * Markdown 图片语法 / 链接图解析（纯函数 · 零平台依赖）。
 * 供 detectMarkdown / 内联解析 / 纯文本投影 / 盘点入队 / 导出共用；不改 selectedText 存储。
 */

import { isImageLinkReference, isImageLinkUrl } from '@/core/excerpt-format/is-image-link-reference'

/** 提取来源：语法图 `![…](…)` vs 链接图 `[…](…)`（判定为图片引用）。 */
export type ExtractedMarkdownImageSourceKind = 'syntax' | 'link'

/** 单张解析出的 Markdown 图片（含可选外层链接包裹）。 */
export type ExtractedMarkdownImage = {
  /** 图片 alt 文本（可为空串）；链接图取链接文案 */
  alt: string
  /** 目标地址原文（已去尖括号包裹；未改 query） */
  rawUrl: string
  /** 可选 title；无则为 null */
  title: string | null
  /** `[![…](…)](source)` 或段内同域来源链；无则为 null */
  wrapperHref: string | null
  /** 语法图 vs 链接图 */
  sourceKind: ExtractedMarkdownImageSourceKind
  /** 在原文中的起始下标（含外层 `[` 若有包裹） */
  start: number
  /** 在原文中的结束下标（不含；含外层 `)` 若有包裹） */
  end: number
}

/** 链接/图片目标解析结果（供 parse-inline 对齐）。 */
export type MarkdownLinkDestination = {
  /** 目标地址（已去尖括号） */
  href: string
  /** 可选 title */
  title: string | null
  /** 相对 destination 起点消费到的结束下标（指向闭合 `)`） */
  closeParenIndex: number
}

/**
 * 规范化图片地址：只去掉 fragment（`#…`），保留 query。
 * 解析失败时回退为 trim 后原文（仍尝试手切 `#`）。
 */
export function normalizeMarkdownImageUrl(url: string): string {
  const trimmed = url.trim()
  if (!trimmed) {
    return ''
  }
  try {
    const parsed = new URL(trimmed)
    parsed.hash = ''
    return parsed.href
  } catch {
    const hash = trimmed.indexOf('#')
    return hash >= 0 ? trimmed.slice(0, hash) : trimmed
  }
}

/**
 * 解析 `](` 之后的目标：尖括号地址、平衡括号裸地址、可选三种 title 定界。
 * `openParenIndex` 指向 `(`；成功时返回闭合 `)` 下标。
 */
export function parseMarkdownLinkDestination(
  input: string,
  openParenIndex: number
): MarkdownLinkDestination | null {
  if (input[openParenIndex] !== '(') {
    return null
  }
  let i = openParenIndex + 1
  while (i < input.length && (input[i] === ' ' || input[i] === '\t' || input[i] === '\n')) {
    i += 1
  }
  if (i >= input.length) {
    return null
  }

  let href = ''
  if (input[i] === '<') {
    const close = input.indexOf('>', i + 1)
    if (close < 0) {
      return null
    }
    href = input.slice(i + 1, close)
    i = close + 1
  } else {
    const destStart = i
    let depth = 0
    while (i < input.length) {
      const ch = input[i]
      if (ch === '\\' && i + 1 < input.length) {
        i += 2
        continue
      }
      if (ch === '(') {
        depth += 1
        i += 1
        continue
      }
      if (ch === ')') {
        if (depth === 0) {
          break
        }
        depth -= 1
        i += 1
        continue
      }
      if (depth === 0 && (ch === ' ' || ch === '\t' || ch === '\n')) {
        break
      }
      i += 1
    }
    href = input.slice(destStart, i)
  }

  href = href.trim()
  if (!href) {
    return null
  }

  while (i < input.length && (input[i] === ' ' || input[i] === '\t' || input[i] === '\n')) {
    i += 1
  }

  let title: string | null = null
  const titleOpen = input[i]
  if (titleOpen === '"' || titleOpen === "'" || titleOpen === '(') {
    const closeCh = titleOpen === '(' ? ')' : titleOpen
    i += 1
    const titleStart = i
    while (i < input.length) {
      if (input[i] === '\\' && i + 1 < input.length) {
        i += 2
        continue
      }
      if (input[i] === closeCh) {
        title = input.slice(titleStart, i)
        i += 1
        break
      }
      i += 1
    }
    if (title === null) {
      return null
    }
    while (i < input.length && (input[i] === ' ' || input[i] === '\t' || input[i] === '\n')) {
      i += 1
    }
  }

  if (input[i] !== ')') {
    return null
  }
  return { href, title, closeParenIndex: i }
}

/**
 * 解析 `[label]` 段：支持嵌套方括号；`startBracket` 指向 `[`。
 * 成功返回 label 与 `]` 之后下标。
 */
function parseBracketLabel(
  input: string,
  startBracket: number
): { label: string; afterClose: number } | null {
  if (input[startBracket] !== '[') {
    return null
  }
  let i = startBracket + 1
  let depth = 1
  while (i < input.length && depth > 0) {
    if (input[i] === '\\' && i + 1 < input.length) {
      i += 2
      continue
    }
    if (input[i] === '[') {
      depth += 1
    } else if (input[i] === ']') {
      depth -= 1
      if (depth === 0) {
        break
      }
    }
    i += 1
  }
  if (depth !== 0 || input[i] !== ']') {
    return null
  }
  return { label: input.slice(startBracket + 1, i), afterClose: i + 1 }
}

type BareImageHit = {
  alt: string
  rawUrl: string
  title: string | null
  /** `!` 起始 */
  bangStart: number
  /** 图片 `)` 之后 */
  afterImage: number
}

/** 从 `!` 起尝试解析一张裸图片 `![…](…)`。 */
function tryParseBareImageAt(input: string, bangStart: number): BareImageHit | null {
  if (input[bangStart] !== '!' || input[bangStart + 1] !== '[') {
    return null
  }
  const label = parseBracketLabel(input, bangStart + 1)
  if (!label) {
    return null
  }
  if (input[label.afterClose] !== '(') {
    return null
  }
  const dest = parseMarkdownLinkDestination(input, label.afterClose)
  if (!dest) {
    return null
  }
  return {
    alt: label.label,
    rawUrl: dest.href,
    title: dest.title,
    bangStart,
    afterImage: dest.closeParenIndex + 1
  }
}

type BareLinkHit = {
  alt: string
  rawUrl: string
  title: string | null
  start: number
  afterLink: number
}

/** 从 `[` 起尝试解析普通链接 `[…](…)`（前面不得是 `!`）。 */
function tryParseBareLinkAt(input: string, startBracket: number): BareLinkHit | null {
  if (input[startBracket] !== '[') {
    return null
  }
  if (startBracket > 0 && input[startBracket - 1] === '!') {
    return null
  }
  const label = parseBracketLabel(input, startBracket)
  if (!label) {
    return null
  }
  if (input[label.afterClose] !== '(') {
    return null
  }
  const dest = parseMarkdownLinkDestination(input, label.afterClose)
  if (!dest) {
    return null
  }
  return {
    alt: label.label,
    rawUrl: dest.href,
    title: dest.title,
    start: startBracket,
    afterLink: dest.closeParenIndex + 1
  }
}

function hostnameOf(href: string): string | null {
  try {
    const host = new URL(href).hostname
    return host || null
  } catch {
    return null
  }
}

/** 链接文案是否等于主机名 / 域名（含裸 host、带协议的 host）。 */
function linkTextMatchesHost(text: string, host: string): boolean {
  const t = text.trim().toLowerCase()
  const h = host.trim().toLowerCase()
  if (!t || !h) {
    return false
  }
  if (t === h) {
    return true
  }
  try {
    const asUrl = new URL(t.startsWith('http') ? t : `https://${t}`)
    return asUrl.hostname.toLowerCase() === h
  } catch {
    return false
  }
}

/**
 * 是否像「来源域名」链：文案空 / 等于自身 host / 等于自身 URL。
 * 用于段内「链接 + 来源」上下文（主机可与图片不同）。
 */
function isSourceAttributionLink(alt: string, href: string): boolean {
  const text = alt.trim()
  const host = hostnameOf(href)
  if (!host) {
    return false
  }
  if (!text) {
    return true
  }
  if (linkTextMatchesHost(text, host)) {
    return true
  }
  const hrefNorm = href.replace(/\/$/, '').toLowerCase()
  if (text.replace(/\/$/, '').toLowerCase() === hrefNorm) {
    return true
  }
  return false
}

/** 同主机可合并来源（与详情投影相邻同域规则对齐）。 */
function isSameHostMergeableSource(
  imageHref: string,
  sourceAlt: string,
  sourceHref: string
): boolean {
  const imageHost = hostnameOf(imageHref)
  const sourceHost = hostnameOf(sourceHref)
  if (!imageHost || !sourceHost) {
    return false
  }
  if (imageHost.toLowerCase() !== sourceHost.toLowerCase()) {
    return false
  }
  return isSourceAttributionLink(sourceAlt, sourceHref)
}

/**
 * 含 `pos` 的「段落」起止（按空行分块；与详情块解析一致：连续非空行同段）。
 * 返回 [paraStart, paraEnd) 原文下标。
 */
function paragraphBounds(text: string, pos: number): { start: number; end: number } {
  let start = pos
  while (start > 0) {
    if (text[start - 1] === '\n') {
      // 上一行是否空行：找上一段行首
      let lineStart = start - 1
      while (lineStart > 0 && text[lineStart - 1] !== '\n') {
        lineStart -= 1
      }
      const prevLine = text.slice(lineStart, start - 1)
      if (prevLine.trim() === '') {
        break
      }
      start = lineStart
      continue
    }
    start -= 1
  }

  let end = pos
  while (end < text.length) {
    if (text[end] === '\n') {
      let next = end + 1
      while (next < text.length && text[next] !== '\n') {
        next += 1
      }
      const nextLine = text.slice(end + 1, next)
      if (nextLine.trim() === '') {
        break
      }
      end = next
      continue
    }
    end += 1
  }
  return { start, end }
}

type ParaLink = {
  alt: string
  rawUrl: string
  title: string | null
  start: number
  end: number
  /** 是否为语法图（本段扫描时跳过，不参与链接图判定） */
  isBangImage: boolean
}

/**
 * 扫描段落内链接/语法图命中（跳过行内代码）；下标相对全文。
 */
function scanParagraphLinks(text: string, paraStart: number, paraEnd: number): ParaLink[] {
  const slice = text.slice(paraStart, paraEnd)
  const out: ParaLink[] = []
  let i = 0
  while (i < slice.length) {
    if (slice[i] === '`') {
      const end = slice.indexOf('`', i + 1)
      if (end > i) {
        i = end + 1
        continue
      }
    }
    if (slice[i] === '!' && slice[i + 1] === '[') {
      const bare = tryParseBareImageAt(slice, i)
      if (bare) {
        out.push({
          alt: bare.alt,
          rawUrl: bare.rawUrl,
          title: bare.title,
          start: paraStart + bare.bangStart,
          end: paraStart + bare.afterImage,
          isBangImage: true
        })
        i = bare.afterImage
        continue
      }
    }
    if (slice[i] === '[') {
      const link = tryParseBareLinkAt(slice, i)
      if (link) {
        out.push({
          alt: link.alt,
          rawUrl: link.rawUrl,
          title: link.title,
          start: paraStart + link.start,
          end: paraStart + link.afterLink,
          isBangImage: false
        })
        i = link.afterLink
        continue
      }
    }
    i += 1
  }
  return out
}

/**
 * 去掉段内已识别链接区间后，剩余是否仅空白 / 换行。
 */
function paragraphRestIsIgnorable(
  text: string,
  paraStart: number,
  paraEnd: number,
  covered: readonly { start: number; end: number }[]
): boolean {
  let i = paraStart
  while (i < paraEnd) {
    const hit = covered.find(c => i >= c.start && i < c.end)
    if (hit) {
      i = hit.end
      continue
    }
    const ch = text[i]
    if (ch !== ' ' && ch !== '\t' && ch !== '\n' && ch !== '\r') {
      return false
    }
    i += 1
  }
  return true
}

/**
 * 链接是否处在「独立成段 / 段内仅链+来源」上下文；若可合并同域来源则带回 wrapper。
 */
function resolveLinkImageContext(
  text: string,
  link: BareLinkHit
): { ok: boolean; wrapperHref: string | null; end: number } {
  if (!isImageLinkUrl(link.rawUrl)) {
    return { ok: false, wrapperHref: null, end: link.afterLink }
  }

  const bounds = paragraphBounds(text, link.start)
  const paraLinks = scanParagraphLinks(text, bounds.start, bounds.end).filter(l => !l.isBangImage)

  if (paraLinks.length === 0) {
    return { ok: false, wrapperHref: null, end: link.afterLink }
  }

  // 本链必须是段内第一条普通链接
  const first = paraLinks[0]
  if (!first || first.start !== link.start) {
    return { ok: false, wrapperHref: null, end: link.afterLink }
  }

  if (paraLinks.length === 1) {
    const standalone = paragraphRestIsIgnorable(text, bounds.start, bounds.end, [first])
    if (
      !isImageLinkReference(link.rawUrl, {
        isStandaloneOrLinkWithSourceOnly: standalone
      })
    ) {
      return { ok: false, wrapperHref: null, end: link.afterLink }
    }
    return { ok: true, wrapperHref: null, end: link.afterLink }
  }

  if (paraLinks.length === 2) {
    const second = paraLinks[1]
    if (!second) {
      return { ok: false, wrapperHref: null, end: link.afterLink }
    }
    const onlyTwo = paragraphRestIsIgnorable(text, bounds.start, bounds.end, [first, second])
    if (!onlyTwo) {
      return { ok: false, wrapperHref: null, end: link.afterLink }
    }
    // 第二链须为来源归因形态（文案≈域名）；同域则写入 wrapperHref
    if (!isSourceAttributionLink(second.alt, second.rawUrl)) {
      return { ok: false, wrapperHref: null, end: link.afterLink }
    }
    if (
      !isImageLinkReference(link.rawUrl, {
        isStandaloneOrLinkWithSourceOnly: true
      })
    ) {
      return { ok: false, wrapperHref: null, end: link.afterLink }
    }
    const wrapperHref = isSameHostMergeableSource(link.rawUrl, second.alt, second.rawUrl)
      ? second.rawUrl
      : null
    // 同域合并时 start/end 覆盖到来源链；跨域仅标图片链本身，来源留给详情段
    const end = wrapperHref != null ? second.end : link.afterLink
    return { ok: true, wrapperHref, end }
  }

  return { ok: false, wrapperHref: null, end: link.afterLink }
}

/**
 * 扫描全文图片命中（含围栏/行内代码跳过）；不去重。
 * 含语法图与独立成段链接图；外层链接包裹时 start/end 覆盖整段。
 */
export function findMarkdownImagesAll(text: string): ExtractedMarkdownImage[] {
  const out: ExtractedMarkdownImage[] = []
  let i = 0
  let inFence = false

  while (i < text.length) {
    // 围栏开闭：行首 ```
    if (text[i] === '`' && text.startsWith('```', i)) {
      const lineStart = i === 0 || text[i - 1] === '\n'
      if (lineStart) {
        inFence = !inFence
        i += 3
        while (i < text.length && text[i] !== '\n') {
          i += 1
        }
        continue
      }
    }

    if (inFence) {
      i += 1
      continue
    }

    // 行内代码：成对反引号
    if (text[i] === '`') {
      const end = text.indexOf('`', i + 1)
      if (end > i) {
        i = end + 1
        continue
      }
    }

    if (text[i] === '!' && text[i + 1] === '[') {
      const bare = tryParseBareImageAt(text, i)
      if (bare) {
        let start = bare.bangStart
        let end = bare.afterImage
        let wrapperHref: string | null = null

        // 外层链接包裹：紧邻 `[` … `](…)`
        if (bare.bangStart > 0 && text[bare.bangStart - 1] === '[') {
          const afterImg = bare.afterImage
          if (text[afterImg] === ']' && text[afterImg + 1] === '(') {
            const wrapDest = parseMarkdownLinkDestination(text, afterImg + 1)
            if (wrapDest) {
              start = bare.bangStart - 1
              end = wrapDest.closeParenIndex + 1
              wrapperHref = wrapDest.href
            }
          }
        }

        out.push({
          alt: bare.alt,
          rawUrl: bare.rawUrl,
          title: bare.title,
          wrapperHref,
          sourceKind: 'syntax',
          start,
          end
        })
        i = end
        continue
      }
    }

    // 链接图：`[alt](url)` 且独立成段 / 段内仅链+来源
    // 外层包裹语法图 `[![…](…)](…)` 先交给 `!` 分支，避免把整段误判成链接图
    if (text[i] === '[') {
      if (text[i + 1] === '!' && text[i + 2] === '[') {
        i += 1
        continue
      }
      const link = tryParseBareLinkAt(text, i)
      if (link) {
        const ctx = resolveLinkImageContext(text, link)
        if (ctx.ok) {
          out.push({
            alt: link.alt,
            rawUrl: link.rawUrl,
            title: link.title,
            wrapperHref: ctx.wrapperHref,
            sourceKind: 'link',
            start: link.start,
            end: ctx.end
          })
          i = ctx.end
          continue
        }
      }
    }

    i += 1
  }

  return out
}

/**
 * 提取 Markdown 图片；按规范化地址去重，保留首次出现位置。
 */
export function extractMarkdownImages(text: string): ExtractedMarkdownImage[] {
  if (!text) {
    return []
  }
  const all = findMarkdownImagesAll(text)
  const seen = new Set<string>()
  const out: ExtractedMarkdownImage[] = []
  for (const img of all) {
    const key = normalizeMarkdownImageUrl(img.rawUrl)
    if (!key || seen.has(key)) {
      continue
    }
    seen.add(key)
    out.push(img)
  }
  return out
}

/** 是否存在至少一张可解析的 http/https 图片（detectMarkdown 强信号）。 */
export function hasParseableHttpMarkdownImage(text: string): boolean {
  for (const img of findMarkdownImagesAll(text)) {
    if (/^https?:\/\//i.test(img.rawUrl.trim())) {
      return true
    }
  }
  return false
}

/**
 * 纯文本投影：图片语法/链接图（含外层包裹）替换为 alt；空 alt → 空串并收敛多余空白。
 * 普通（非图片）链接语法不动。
 */
export function replaceMarkdownImagesWithAlt(text: string): string {
  if (!text) {
    return text
  }
  const hits = findMarkdownImagesAll(text)
  if (hits.length === 0) {
    return text
  }

  let result = text
  // 从后往前替换，避免下标漂移
  for (let k = hits.length - 1; k >= 0; k -= 1) {
    const hit = hits[k]
    if (!hit) {
      continue
    }
    result = result.slice(0, hit.start) + hit.alt + result.slice(hit.end)
  }

  // 收敛因空 alt 产生的多余空白（压同行多空格；去首尾空行；连续空行最多留一）
  const lines = result
    .split('\n')
    .map(line => line.replace(/[ \t]{2,}/g, ' ').replace(/^[ \t]+|[ \t]+$/g, ''))
  while (lines.length > 0 && lines[0] === '') {
    lines.shift()
  }
  while (lines.length > 0 && lines[lines.length - 1] === '') {
    lines.pop()
  }
  const compacted: string[] = []
  for (const line of lines) {
    if (line === '' && compacted[compacted.length - 1] === '') {
      continue
    }
    compacted.push(line)
  }
  return compacted.join('\n')
}
