/**
 * 手动录入：剪贴板 text/html → Markdown（含图片语法）。
 * 复用划词/框选序列化器；无第二套 HTML→MD 逻辑。
 *
 * 安全边界：只用 DOMParser 解析离线文档，绝不把剪贴板 HTML 插入活 DOM /
 * 绝不 innerHTML 到页面节点。DOMParser 文档不执行脚本、不加载资源。
 *
 * data: / blob: 图片地址由既有 resolveHtmlImageUrl 拒绝并落缺失哨兵；
 * 本批不把 base64 塞进正文（正文上限 10000 且会污染同步）。
 */

import { serializeRootToMarkdown } from '@/core/capture/selection-dom-to-markdown'

/** 剪贴板 HTML 体积上限；超过走默认纯文本粘贴。 */
const PASTED_HTML_MAX_LENGTH = 2_000_000 as const

/**
 * 无可用 base 时的哨兵基址：协议相对 `//host/path` 能解析到真实 host；
 * 纯相对路径会落到哨兵 host，抓取失败走缺失明示，不静默丢图。
 */
const PASTE_BASE_HREF_SENTINEL = 'https://yiveno.invalid/' as const

function isAbsoluteHttpUrl(value: string): boolean {
  const parsed = URL.parse(value)
  return Boolean(parsed && (parsed.protocol === 'http:' || parsed.protocol === 'https:'))
}

/**
 * 将粘贴的富文本 HTML 转为含图片语法的 Markdown。
 * @returns 可插入正文的 Markdown；应走默认纯文本粘贴时返回 null。
 */
export function convertPastedRichHtmlToMarkdown(
  html: string,
  baseHrefHint?: string
): string | null {
  if (!html || html.length > PASTED_HTML_MAX_LENGTH) {
    return null
  }

  // 仅 DOMParser：离线文档、不执行脚本、不加载资源（见文件头安全边界）
  const doc = new DOMParser().parseFromString(html, 'text/html')
  if (!doc.body?.querySelector('img')) {
    return null
  }

  let baseHref: string = PASTE_BASE_HREF_SENTINEL
  const baseEl = doc.querySelector('base')
  const baseAttr = (baseEl?.getAttribute('href') ?? '').trim()
  if (baseAttr && isAbsoluteHttpUrl(baseAttr)) {
    baseHref = baseAttr
  } else if (baseHrefHint && isAbsoluteHttpUrl(baseHrefHint.trim())) {
    baseHref = baseHrefHint.trim()
  }

  const markdown = serializeRootToMarkdown(doc.body, baseHref).trim()
  return markdown.length > 0 ? markdown : null
}
