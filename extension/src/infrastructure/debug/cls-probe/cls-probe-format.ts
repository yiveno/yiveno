/**
 * CLS 探针 console.warn 单行文案（纯函数；扩展错误页勿再渲染 [object Object]）。
 */

export type ClsProbeWarnFormatInput = {
  value: number
  cumulative: number
  page: string
  sources: string[]
  hadRecentInput: boolean
  startTime: number
  /** 同源聚合次数（含首条）；>1 时写入单行 */
  repeatCount?: number
  /** 同源最大单条 value；有聚合时写入 */
  maxValue?: number
}

/** sources 空时明示，避免空白歧义 */
export function formatClsProbeSources(sources: readonly string[]): string {
  return sources.length === 0 ? '(空)' : sources.join(', ')
}

/**
 * 单行可读 warn；不含对象第二参。
 * kind 只影响前缀文案；字段集合固定 + 可选聚合字段。
 */
export function formatClsProbeWarnLine(
  kind: 'single' | 'cumulative',
  input: ClsProbeWarnFormatInput
): string {
  const head =
    kind === 'single'
      ? '[yiveno][cls-probe] 单条 layout-shift > 0.01'
      : '[yiveno][cls-probe] 累计 CLS > 0.05'
  const parts = [
    head,
    `value=${input.value}`,
    `cumulative=${input.cumulative}`,
    `page=${input.page}`,
    `sources=${formatClsProbeSources(input.sources)}`,
    `hadRecentInput=${input.hadRecentInput}`,
    `startTime=${input.startTime}`
  ]
  if (typeof input.repeatCount === 'number' && input.repeatCount > 1) {
    parts.push(`repeats=${input.repeatCount}`)
  }
  if (typeof input.maxValue === 'number' && Number.isFinite(input.maxValue)) {
    parts.push(`maxValue=${input.maxValue}`)
  }
  return parts.join(' ')
}
