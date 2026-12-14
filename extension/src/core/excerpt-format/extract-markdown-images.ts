/**
 * Markdown 图片语法解析（纯函数 · 零平台依赖）。
 * 供 detectMarkdown / 内联解析 / 纯文本投影共用；不改 selectedText 存储。
 */

/** 单张解析出的 Markdown 图片（含可选外层链接包裹）。 */
export type ExtractedMarkdownImage = {
  /** 图片 alt 文本（可为空串） */
  alt: string
  /** 目标地址原文（已去尖括号包裹；未改 query） */
  rawUrl: string
  /** 可选 title；无则为 null */
  title: string | null
  /** `[![…](…)](source)` 外层来源地址；无包裹则为 null */
  wrapperHref: string | null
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

/**
 * 扫描全文图片命中（含围栏/行内代码跳过）；不去重。
 * 外层链接包裹时 start/end 覆盖整段 `[![…](…)](…)`。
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
          start,
          end
        })
        i = end
        continue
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
 * 纯文本投影：图片语法（含外层包裹）替换为 alt；空 alt → 空串并收敛多余空白。
 * 普通链接语法不动。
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
