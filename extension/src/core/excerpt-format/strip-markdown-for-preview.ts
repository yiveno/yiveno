/**
 * 扫读卡显示层去 Markdown 符号（仅派生展示文本；不改 selectedText）。
 * 调用方须先 `detectMarkdown` 为真再调用；判否时原样用原文。
 */

/** 表格分隔行整行删除。 */
const RE_TABLE_SEP_LINE = /^\s*\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)+\|?\s*$/
/** 围栏行删除。 */
const RE_FENCE_LINE = /^\s*```.*$/

/**
 * 轻度去符号：留内文，去掉常见 Markdown 标记，便于扫读卡预览。
 */
export function stripMarkdownForPreview(text: string): string {
  const lines = text.split('\n')
  const out: string[] = []

  for (const line of lines) {
    if (RE_FENCE_LINE.test(line) || RE_TABLE_SEP_LINE.test(line)) {
      continue
    }

    let s = line
    // 标题井号前缀
    s = s.replace(/^#{1,6}\s+/, '')
    // 列表项目符号 / 编号
    s = s.replace(/^(\s*)([-*+]|\d+\.)\s+/, '$1')
    // 引用大于号
    s = s.replace(/^(\s*)>\s?/, '$1')
    // 图片 → alt
    s = s.replace(/!\[([^\]]*)]\([^)]*\)/g, '$1')
    // 链接 → 文字
    s = s.replace(/\[([^\]]*)]\([^)]*\)/g, '$1')
    // 粗体 / 斜体 / 删除线 / 行内代码
    s = s.replace(/\*\*([^*]+)\*\*/g, '$1')
    s = s.replace(/__([^_]+)__/g, '$1')
    s = s.replace(/\*([^*]+)\*/g, '$1')
    s = s.replace(/_([^_]+)_/g, '$1')
    s = s.replace(/~~([^~]+)~~/g, '$1')
    s = s.replace(/`([^`]+)`/g, '$1')
    // 表格竖线 → 空格
    if (s.includes('|')) {
      s = s
        .replace(/\|/g, ' ')
        .replace(/[ \t]{2,}/g, ' ')
        .trim()
    }

    out.push(s)
  }

  return out.join('\n')
}
