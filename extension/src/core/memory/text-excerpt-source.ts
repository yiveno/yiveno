/**
 * 摘录来源抽象层：划词 / 截图 / 手动 / 自动提炼为等价类别；
 * URL / 页标题 / 域名仅为可选出处属性，禁止为无来源文本伪造。
 */

import type { MemoryItem, TextExcerptMemoryItem } from '@/core/memory/memory-item'
import type { TextExcerptPayload } from '@/core/memory/payload'

/** 出处行：页名 · 域名；无页名则仅域名（与 formatExcerptProvenance 同规则）。 */
function combinePageTitleAndDomain(pageTitle: string, domain: string): string {
  const page = pageTitle.trim()
  const host = domain.trim()
  if (page && host && page !== host) {
    return `${page} · ${host}`
  }
  return page || host
}

/** 摘录捕获来源类别（展示与去重身份用；≠ CaptureEntry 枚举全集）。 */
export type TextExcerptCaptureKind =
  | 'selection' // 划词选区
  | 'screenshot' // 框选截图识别
  | 'manual' // 手动录入
  | 'auto_extract' // 打开页自动提炼

export interface ResolvedTextExcerptSource {
  kind: TextExcerptCaptureKind
  sourceUrl?: string
  sourceLabel?: string
  pageTitle: string
  domain?: string
  /** 出处展示行：优先 sourceLabel，否则页标题 · 域名组合。 */
  provenanceLabel: string
}

/** 解析摘录条目的来源类别与出处展示字段。 */
export function resolveTextExcerptSource(
  item: TextExcerptMemoryItem | MemoryItem
): ResolvedTextExcerptSource {
  if (item.type !== 'text_excerpt') {
    throw new Error('resolveTextExcerptSource 仅接受 text_excerpt')
  }

  const { payload, clues } = item
  let kind: TextExcerptCaptureKind = 'selection'
  if (payload.origin === 'auto_extract') {
    kind = 'auto_extract'
  } else if (clues.captureEntry === 'region_capture') {
    kind = 'screenshot'
  } else if (clues.captureEntry === 'manual') {
    kind = 'manual'
  }

  const sourceUrl = payload.sourceUrl?.trim() || undefined
  const sourceLabel = payload.sourceLabel?.trim() || undefined
  const pageTitle = payload.pageTitle
  const domain = payload.domain?.trim() || undefined

  const provenanceLabel = sourceLabel
    ? sourceLabel
    : combinePageTitleAndDomain(pageTitle, domain ?? '')

  return {
    kind,
    pageTitle,
    provenanceLabel,
    ...(sourceUrl ? { sourceUrl } : {}),
    ...(sourceLabel ? { sourceLabel } : {}),
    ...(domain ? { domain } : {})
  }
}

/**
 * 摘录来源身份（去重与展示统一入口）。
 * 有 sourceUrl → URL；否则有 sourceLabel → trim 后说明；否则空串。
 */
export function getTextExcerptSourceIdentity(
  payload: Pick<TextExcerptPayload, 'sourceUrl' | 'sourceLabel'>
): string {
  const url = payload.sourceUrl?.trim()
  if (url) {
    return url
  }
  const label = payload.sourceLabel?.trim()
  if (label) {
    return label
  }
  return ''
}
