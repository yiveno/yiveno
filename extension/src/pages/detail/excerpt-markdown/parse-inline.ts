/**
 * 内联 Markdown 解析（优先级：行内代码 > 图片/链接 > 粗体 > 斜体/删除线；反斜杠转义）。
 */

import type { MdInline } from '@/pages/detail/excerpt-markdown/types'

const SAFE_PROTO = /^(https?:|mailto:)/i
const BARE_URL = /https?:\/\/[^\s<>\[\]()]+/gi

function isSafeHref(href: string): boolean {
  return SAFE_PROTO.test(href.trim())
}

function domainFromUrl(href: string): string {
  try {
    return new URL(href).hostname || href
  } catch {
    return href
  }
}

function pushText(out: MdInline[], value: string): void {
  if (!value) {
    return
  }
  const last = out[out.length - 1]
  if (last?.type === 'text') {
    last.value += value
  } else {
    out.push({ type: 'text', value })
  }
}

/** 在已解析片段上再挂裸 URL（跳过已是 link/code 的区间由上层保证只对 text 调用）。 */
function autolinkText(value: string): MdInline[] {
  const out: MdInline[] = []
  let last = 0
  BARE_URL.lastIndex = 0
  let m: RegExpExecArray | null
  while ((m = BARE_URL.exec(value)) !== null) {
    if (m.index > last) {
      pushText(out, value.slice(last, m.index))
    }
    const href = m[0].replace(/[.,;:!?)]+$/, '')
    const trailing = m[0].slice(href.length)
    if (isSafeHref(href)) {
      out.push({ type: 'link', href, children: [{ type: 'text', value: href }] })
    } else {
      pushText(out, href)
    }
    if (trailing) {
      pushText(out, trailing)
    }
    last = m.index + m[0].length
  }
  if (last < value.length) {
    pushText(out, value.slice(last))
  }
  return out.length > 0 ? out : [{ type: 'text', value }]
}

function finalizeAutolink(nodes: MdInline[]): MdInline[] {
  const out: MdInline[] = []
  for (const n of nodes) {
    if (n.type === 'text') {
      out.push(...autolinkText(n.value))
    } else if (n.type === 'strong' || n.type === 'em' || n.type === 'del' || n.type === 'link') {
      out.push({ ...n, children: finalizeAutolink(n.children) } as MdInline)
    } else {
      out.push(n)
    }
  }
  return out
}

/**
 * 解析一行/一段内联内容。
 * `enableAutolink` 默认 true；表格单元格等同样适用。
 */
export function parseInline(input: string, enableAutolink = true): MdInline[] {
  const nodes = parseInlineCore(input)
  return enableAutolink ? finalizeAutolink(nodes) : nodes
}

function parseInlineCore(input: string): MdInline[] {
  const out: MdInline[] = []
  let i = 0

  while (i < input.length) {
    const ch = input[i]

    // 反斜杠转义
    if (ch === '\\' && i + 1 < input.length) {
      pushText(out, input[i + 1] ?? '')
      i += 2
      continue
    }

    // 行内代码
    if (ch === '`') {
      const end = input.indexOf('`', i + 1)
      if (end > i) {
        out.push({ type: 'code', value: input.slice(i + 1, end) })
        i = end + 1
        continue
      }
    }

    // 图片 ![alt](url)
    if (ch === '!' && input[i + 1] === '[') {
      const img = matchLinkLike(input, i + 1)
      if (img) {
        const hrefRaw = img.href.trim()
        const safe = isSafeHref(hrefRaw) && /^https?:/i.test(hrefRaw)
        const alt = img.label
        const domain = safe ? domainFromUrl(hrefRaw) : ''
        out.push({
          type: 'image_chip',
          alt,
          href: safe ? hrefRaw : null,
          domain: alt ? domain : domain || domainFromUrl(hrefRaw)
        })
        i = img.end
        continue
      }
    }

    // 链接 [text](url)
    if (ch === '[') {
      const link = matchLinkLike(input, i)
      if (link) {
        const href = link.href.trim()
        if (isSafeHref(href)) {
          out.push({
            type: 'link',
            href,
            children: parseInlineCore(link.label)
          })
        } else {
          // 不安全协议：整段按字面文本
          pushText(out, input.slice(i, link.end))
        }
        i = link.end
        continue
      }
    }

    // 粗体 ** / __
    if ((ch === '*' && input[i + 1] === '*') || (ch === '_' && input[i + 1] === '_')) {
      const marker = ch + ch
      const end = findClosing(input, i + 2, marker)
      if (end >= 0) {
        out.push({
          type: 'strong',
          children: parseInlineCore(input.slice(i + 2, end))
        })
        i = end + 2
        continue
      }
    }

    // 删除线 ~~
    if (ch === '~' && input[i + 1] === '~') {
      const end = findClosing(input, i + 2, '~~')
      if (end >= 0) {
        out.push({
          type: 'del',
          children: parseInlineCore(input.slice(i + 2, end))
        })
        i = end + 2
        continue
      }
    }

    // 斜体 * / _
    if (ch === '*' || ch === '_') {
      const end = findClosing(input, i + 1, ch)
      if (end >= 0) {
        out.push({
          type: 'em',
          children: parseInlineCore(input.slice(i + 1, end))
        })
        i = end + 1
        continue
      }
    }

    pushText(out, ch ?? '')
    i += 1
  }

  return out
}

function findClosing(input: string, from: number, marker: string): number {
  let i = from
  while (i < input.length) {
    if (input[i] === '\\' && i + 1 < input.length) {
      i += 2
      continue
    }
    if (input.startsWith(marker, i)) {
      return i
    }
    i += 1
  }
  return -1
}

function matchLinkLike(
  input: string,
  startBracket: number
): { label: string; href: string; end: number } | null {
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
    }
    if (depth > 0) {
      i += 1
    }
  }
  if (depth !== 0 || input[i] !== ']') {
    return null
  }
  const label = input.slice(startBracket + 1, i)
  i += 1
  if (input[i] !== '(') {
    return null
  }
  const hrefStart = i + 1
  let j = hrefStart
  let paren = 1
  while (j < input.length && paren > 0) {
    if (input[j] === '\\' && j + 1 < input.length) {
      j += 2
      continue
    }
    if (input[j] === '(') {
      paren += 1
    } else if (input[j] === ')') {
      paren -= 1
    }
    if (paren > 0) {
      j += 1
    }
  }
  if (paren !== 0 || input[j] !== ')') {
    return null
  }
  const href = input.slice(hrefStart, j)
  return { label, href, end: j + 1 }
}
