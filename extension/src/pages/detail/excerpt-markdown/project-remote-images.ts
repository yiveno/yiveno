/**
 * 渲染层：把独立远程图片（及同主机来源行）投影为远程图片节点。
 * 含语法图与独立成段链接图（URL 判定走 core `isImageLinkUrl`）；不改 AST / selectedText。
 */

import { isImageLinkUrl } from '@/core/excerpt-format/is-image-link-reference'
import type {
  MdBlock,
  MdInline,
  MdProjectedBlock,
  MdRemoteImagePlaceholder
} from '@/pages/detail/excerpt-markdown/types'

type SoloImageHit = {
  alt: string
  domain: string
  imageHref: string | null
  /** 外层链接包裹图片时的来源地址（可能与图片地址相同）。 */
  wrapperHref: string | null
  /** 同段内尾随的来源链接（已判定可合并）。 */
  trailingSourceHref: string | null
  /**
   * 是否为独立成段链接图（URL 走 `isImageLinkUrl`）。
   * 为 true 时下一段跨域来源归因链可与同段尾随同规则吸收；语法图为 false。
   */
  fromLinkImage: boolean
}

function hostnameOf(href: string): string | null {
  try {
    const host = new URL(href).hostname
    return host || null
  } catch {
    return null
  }
}

function isSafeHttpHref(href: string | null | undefined): href is string {
  if (!href) {
    return false
  }
  try {
    const protocol = new URL(href).protocol
    return protocol === 'http:' || protocol === 'https:'
  } catch {
    return false
  }
}

function isIgnorableInline(node: MdInline): boolean {
  if (node.type === 'br') {
    return true
  }
  if (node.type === 'text') {
    return node.value.trim() === ''
  }
  return false
}

function stripIgnorable(nodes: readonly MdInline[]): MdInline[] {
  return nodes.filter(n => !isIgnorableInline(n))
}

function linkPlainText(nodes: readonly MdInline[]): string {
  return nodes
    .map(n => {
      if (n.type === 'text') {
        return n.value
      }
      if (n.type === 'br') {
        return ' '
      }
      if ('children' in n) {
        return linkPlainText(n.children)
      }
      return ''
    })
    .join('')
    .trim()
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

/** 文案空 / 等于自身 host / 等于自身 URL → 来源归因链。 */
function isSourceAttributionLink(link: Extract<MdInline, { type: 'link' }>): boolean {
  const linkHost = hostnameOf(link.href)
  if (!linkHost) {
    return false
  }
  const text = linkPlainText(link.children)
  if (!text) {
    return true
  }
  if (linkTextMatchesHost(text, linkHost)) {
    return true
  }
  const hrefNorm = link.href.replace(/\/$/, '').toLowerCase()
  if (text.replace(/\/$/, '').toLowerCase() === hrefNorm) {
    return true
  }
  return false
}

/**
 * 同主机可合并来源（相邻同域规则）。
 * 文案为空、等于图片主机、或整段就是该 URL → 视为重复来源行。
 */
function isMergeableSourceLink(
  link: Extract<MdInline, { type: 'link' }>,
  imageHost: string
): boolean {
  const linkHost = hostnameOf(link.href)
  if (!linkHost || !imageHost) {
    return false
  }
  if (linkHost.toLowerCase() !== imageHost.toLowerCase()) {
    return false
  }
  return isSourceAttributionLink(link)
}

/**
 * 段内尾随链是否可并入图片占位：
 * - 同域合并（语法图 / 链接图共用）；或
 * - 链接图：跨域来源归因链（ChatGPT 复制形态）
 */
function canAbsorbTrailingSource(
  link: Extract<MdInline, { type: 'link' }>,
  imageHost: string,
  fromLinkImage: boolean
): boolean {
  if (imageHost && isMergeableSourceLink(link, imageHost)) {
    return true
  }
  return fromLinkImage && isSourceAttributionLink(link)
}

function trySoloImage(nodes: readonly MdInline[]): SoloImageHit | null {
  const meaningful = stripIgnorable(nodes)
  if (meaningful.length === 0) {
    return null
  }

  let image: {
    alt: string
    domain: string
    href: string | null
  } | null = null
  let wrapperHref: string | null = null
  let restStart = 0
  let fromLinkImage = false

  const first = meaningful[0]
  if (first?.type === 'image_chip') {
    image = first
    restStart = 1
  } else if (first?.type === 'link') {
    const inner = stripIgnorable(first.children)
    if (inner.length === 1 && inner[0]?.type === 'image_chip') {
      image = inner[0]
      wrapperHref = first.href
      restStart = 1
    } else if (isImageLinkUrl(first.href)) {
      // 独立成段链接图：URL 判定与 extractMarkdownImages 共用 isImageLinkUrl
      const alt = linkPlainText(first.children)
      const host = hostnameOf(first.href) || ''
      image = { alt, domain: host, href: first.href }
      restStart = 1
      fromLinkImage = true
    }
  }

  if (!image) {
    return null
  }

  const rest = meaningful.slice(restStart)
  let trailingSourceHref: string | null = null
  if (rest.length === 1 && rest[0]?.type === 'link') {
    const host = image.domain || (image.href ? hostnameOf(image.href) : null) || ''
    if (canAbsorbTrailingSource(rest[0], host, fromLinkImage)) {
      trailingSourceHref = rest[0].href
    } else {
      return null
    }
  } else if (rest.length > 0) {
    return null
  }

  return {
    alt: image.alt,
    domain: image.domain || (image.href ? hostnameOf(image.href) : '') || '',
    imageHref: image.href,
    wrapperHref,
    trailingSourceHref,
    fromLinkImage
  }
}

function trySoloSourceLink(nodes: readonly MdInline[]): Extract<MdInline, { type: 'link' }> | null {
  const meaningful = stripIgnorable(nodes)
  if (meaningful.length !== 1 || meaningful[0]?.type !== 'link') {
    return null
  }
  return meaningful[0]
}

function buildPlaceholder(
  hit: SoloImageHit,
  nextLinkHref: string | null
): MdRemoteImagePlaceholder {
  const imageHref = isSafeHttpHref(hit.imageHref) ? hit.imageHref : null
  const candidates = [hit.wrapperHref, hit.trailingSourceHref, nextLinkHref].filter(
    (h): h is string => Boolean(h)
  )

  let sourceHref: string | null = null
  for (const candidate of candidates) {
    if (!isSafeHttpHref(candidate)) {
      continue
    }
    if (imageHref && candidate === imageHref) {
      continue
    }
    sourceHref = candidate
    break
  }

  return {
    type: 'remote_image_placeholder',
    alt: hit.alt,
    domain: hit.domain,
    imageHref,
    sourceHref
  }
}

function projectBlockList(blocks: readonly MdBlock[]): MdProjectedBlock[] {
  const out: MdProjectedBlock[] = []
  let i = 0
  while (i < blocks.length) {
    const block = blocks[i]
    if (!block) {
      break
    }

    if (block.type === 'paragraph') {
      const hit = trySoloImage(block.children)
      if (hit) {
        let nextLinkHref: string | null = null
        const next = blocks[i + 1]
        if (next?.type === 'paragraph') {
          const solo = trySoloSourceLink(next.children)
          const host = hit.domain || (hit.imageHref ? hostnameOf(hit.imageHref) : '') || ''
          // 与同段尾随同一规则：同 host 合并；仅链接图可吸收跨域来源归因链
          if (solo && canAbsorbTrailingSource(solo, host, hit.fromLinkImage)) {
            nextLinkHref = solo.href
            i += 1
          }
        }
        out.push(buildPlaceholder(hit, nextLinkHref))
        i += 1
        continue
      }
      out.push(block)
      i += 1
      continue
    }

    if (block.type === 'blockquote') {
      out.push({ type: 'blockquote', children: projectBlockList(block.children) })
      i += 1
      continue
    }

    if (block.type === 'ul' || block.type === 'ol') {
      const items = block.items.map(item => ({
        children: projectBlockList(item.children)
      }))
      out.push(
        block.type === 'ul' ? { type: 'ul', items } : { type: 'ol', start: block.start, items }
      )
      i += 1
      continue
    }

    out.push(block)
    i += 1
  }
  return out
}

/** 将解析块投影为含远程图片占位的渲染块列表。 */
export function projectRemoteImages(blocks: readonly MdBlock[]): MdProjectedBlock[] {
  return projectBlockList(blocks)
}
