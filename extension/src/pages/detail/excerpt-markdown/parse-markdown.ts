/**
 * 行式块解析 → AST（detail 专属；子集外语法留在段落字面）。
 */

import { parseInline } from '@/pages/detail/excerpt-markdown/parse-inline'
import type { MdAlign, MdBlock, MdListItem } from '@/pages/detail/excerpt-markdown/types'

const RE_ATX = /^(#{1,6})\s+(.*)$/
const RE_FENCE_OPEN = /^```([\w-]*)\s*$/
const RE_FENCE_CLOSE = /^```\s*$/
const RE_HR = /^(\*{3,}|-{3,}|_{3,})\s*$/
const RE_UL = /^(\s*)([-*+])\s+(.*)$/
const RE_OL = /^(\s*)(\d+)\.\s+(.*)$/
const RE_BQ = /^(>\s?)(.*)$/
const RE_TABLE_SEP = /^\s*\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)+\|?\s*$/

/** 解析整段 Markdown 为块 AST。 */
export function parseMarkdown(source: string): MdBlock[] {
  const lines = source.replace(/\r\n?/g, '\n').split('\n')
  return parseBlocks(lines, 0, lines.length, 0).blocks
}

function parseBlocks(
  lines: string[],
  start: number,
  end: number,
  baseIndent: number
): { blocks: MdBlock[]; next: number } {
  const blocks: MdBlock[] = []
  let i = start

  while (i < end) {
    const line = lines[i] ?? ''

    // 空行跳过
    if (line.trim() === '') {
      i += 1
      continue
    }

    // 围栏代码
    const fenceOpen = line.match(RE_FENCE_OPEN)
    if (fenceOpen && leadingSpaces(line) <= baseIndent) {
      const lang = fenceOpen[1] ?? ''
      const body: string[] = []
      i += 1
      let closed = false
      while (i < end) {
        const cur = lines[i] ?? ''
        if (RE_FENCE_CLOSE.test(cur)) {
          closed = true
          i += 1
          break
        }
        body.push(cur)
        i += 1
      }
      // 未闭合：延至文末（含 10k 截断残缺）
      void closed
      blocks.push({ type: 'code', lang, value: body.join('\n') })
      continue
    }

    // 分隔线
    if (RE_HR.test(line.trim()) && !line.includes('|')) {
      blocks.push({ type: 'hr' })
      i += 1
      continue
    }

    // ATX 标题
    const atx = line.match(RE_ATX)
    if (atx && leadingSpaces(line) === 0) {
      const level = Math.min(6, Math.max(1, (atx[1] ?? '#').length)) as 1 | 2 | 3 | 4 | 5 | 6
      blocks.push({
        type: 'heading',
        level,
        children: parseInline((atx[2] ?? '').trim())
      })
      i += 1
      continue
    }

    // 引用
    if (RE_BQ.test(line)) {
      const bqLines: string[] = []
      while (i < end) {
        const cur = lines[i] ?? ''
        if (cur.trim() === '') {
          // 空行结束引用（与常见 MD 一致）
          break
        }
        const m = cur.match(RE_BQ)
        if (!m) {
          break
        }
        bqLines.push(m[2] ?? '')
        i += 1
      }
      const inner = parseBlocks(bqLines, 0, bqLines.length, 0).blocks
      blocks.push({
        type: 'blockquote',
        children: inner.length > 0 ? inner : [{ type: 'paragraph', children: [] }]
      })
      continue
    }

    // 表格：表头 + 分隔行
    if (looksLikeTableHeader(line) && i + 1 < end && RE_TABLE_SEP.test(lines[i + 1] ?? '')) {
      const headerCells = splitTableRow(line)
      const align = parseAlignRow(lines[i + 1] ?? '')
      i += 2
      const rows: ReturnType<typeof splitTableRow>[] = []
      while (i < end) {
        const cur = lines[i] ?? ''
        if (cur.trim() === '' || !cur.includes('|')) {
          break
        }
        rows.push(splitTableRow(cur))
        i += 1
      }
      const colCount = Math.max(headerCells.length, align.length)
      const pad = (cells: string[]) => {
        const c = cells.slice(0, colCount)
        while (c.length < colCount) {
          c.push('')
        }
        return c
      }
      blocks.push({
        type: 'table',
        align: padAlign(align, colCount),
        header: pad(headerCells).map(c => parseInline(c.trim())),
        rows: rows.map(r => pad(r).map(c => parseInline(c.trim())))
      })
      continue
    }

    // 列表
    const ul = line.match(RE_UL)
    const ol = line.match(RE_OL)
    if (ul || ol) {
      const listIndent = leadingSpaces(line)
      if (listIndent >= baseIndent) {
        const parsed = parseList(lines, i, end, listIndent, Boolean(ol))
        blocks.push(parsed.block)
        i = parsed.next
        continue
      }
    }

    // 段落（单换行 → br / breaks）
    const paraLines: string[] = []
    while (i < end) {
      const cur = lines[i] ?? ''
      if (cur.trim() === '') {
        break
      }
      if (isBlockStart(cur, baseIndent) && paraLines.length > 0) {
        break
      }
      // 伪表格行（无分隔）留在段落
      paraLines.push(cur)
      i += 1
      // 若下一行是块起始，停
      if (i < end && isBlockStart(lines[i] ?? '', baseIndent)) {
        break
      }
    }
    const children = joinParagraphInlines(paraLines)
    if (children.length > 0) {
      blocks.push({ type: 'paragraph', children })
    }
  }

  return { blocks, next: i }
}

function joinParagraphInlines(paraLines: string[]): ReturnType<typeof parseInline> {
  const parts: ReturnType<typeof parseInline> = []
  paraLines.forEach((line, idx) => {
    if (idx > 0) {
      parts.push({ type: 'br' })
    }
    parts.push(...parseInline(line))
  })
  return parts
}

function isBlockStart(line: string, baseIndent: number): boolean {
  if (line.trim() === '') {
    return true
  }
  if (RE_FENCE_OPEN.test(line) && leadingSpaces(line) <= baseIndent) {
    return true
  }
  if (RE_HR.test(line.trim()) && !line.includes('|')) {
    return true
  }
  if (RE_ATX.test(line) && leadingSpaces(line) === 0) {
    return true
  }
  if (RE_BQ.test(line)) {
    return true
  }
  if (RE_UL.test(line) || RE_OL.test(line)) {
    return true
  }
  if (looksLikeTableHeader(line)) {
    return false // 段落收集器自行判断；表头+sep 在主循环处理
  }
  return false
}

function parseList(
  lines: string[],
  start: number,
  end: number,
  listIndent: number,
  ordered: boolean
): { block: MdBlock; next: number } {
  const items: MdListItem[] = []
  let i = start
  let startNum = 1
  let first = true

  while (i < end) {
    const line = lines[i] ?? ''
    if (line.trim() === '') {
      // 空行：若后面仍是同级列表则继续，否则结束
      const peek = peekNextNonEmpty(lines, i + 1, end)
      if (!peek || !isListItemAtIndent(peek.line, listIndent, ordered)) {
        break
      }
      i = peek.index
      continue
    }

    const ul = line.match(RE_UL)
    const ol = line.match(RE_OL)
    const m = ordered ? ol : ul
    if (!m || leadingSpaces(line) !== listIndent) {
      break
    }
    if (ordered && first && ol) {
      startNum = Number(ol[2] ?? '1') || 1
      first = false
    } else {
      first = false
    }

    const itemContent = m[3] ?? ''
    i += 1

    // 收集续行与嵌套
    const itemLines: string[] = [itemContent]
    const nestedBlocks: MdBlock[] = []

    while (i < end) {
      const cur = lines[i] ?? ''
      if (cur.trim() === '') {
        const peek = peekNextNonEmpty(lines, i + 1, end)
        if (peek && isListItemAtIndent(peek.line, listIndent, ordered)) {
          break
        }
        if (peek && leadingSpaces(peek.line) >= listIndent + 2) {
          i += 1
          continue
        }
        break
      }

      const curIndent = leadingSpaces(cur)
      // 嵌套列表（+2 空格）
      if (curIndent >= listIndent + 2 && (RE_UL.test(cur) || RE_OL.test(cur))) {
        const nested = parseList(lines, i, end, curIndent, Boolean(cur.match(RE_OL)))
        nestedBlocks.push(nested.block)
        i = nested.next
        continue
      }

      // 同级列表项
      if (isListItemAtIndent(cur, listIndent, ordered)) {
        break
      }

      // 续行（缩进 ≥ listIndent+2 或紧跟内容行）
      if (curIndent >= listIndent + 2) {
        itemLines.push(cur.slice(listIndent + 2))
        i += 1
        continue
      }

      break
    }

    const paraChildren = joinParagraphInlines(itemLines)
    const children: MdBlock[] = []
    if (paraChildren.length > 0) {
      children.push({ type: 'paragraph', children: paraChildren })
    }
    children.push(...nestedBlocks)
    items.push({ children })
  }

  const block: MdBlock = ordered ? { type: 'ol', start: startNum, items } : { type: 'ul', items }
  return { block, next: i }
}

function isListItemAtIndent(line: string, indent: number, ordered: boolean): boolean {
  if (leadingSpaces(line) !== indent) {
    return false
  }
  return ordered ? RE_OL.test(line) : RE_UL.test(line)
}

function peekNextNonEmpty(
  lines: string[],
  from: number,
  end: number
): { line: string; index: number } | null {
  for (let i = from; i < end; i += 1) {
    const line = lines[i] ?? ''
    if (line.trim() !== '') {
      return { line, index: i }
    }
  }
  return null
}

function leadingSpaces(line: string): number {
  const m = line.match(/^[ \t]*/)
  return m ? m[0].replace(/\t/g, '  ').length : 0
}

function looksLikeTableHeader(line: string): boolean {
  return line.includes('|') && line.trim().length > 0
}

function splitTableRow(line: string): string[] {
  let s = line.trim()
  if (s.startsWith('|')) {
    s = s.slice(1)
  }
  if (s.endsWith('|')) {
    s = s.slice(0, -1)
  }
  return s.split('|').map(c => c.trim())
}

function parseAlignRow(line: string): MdAlign[] {
  return splitTableRow(line).map(cell => {
    const t = cell.trim()
    const left = t.startsWith(':')
    const right = t.endsWith(':')
    if (left && right) {
      return 'center'
    }
    if (right) {
      return 'right'
    }
    if (left) {
      return 'left'
    }
    return null
  })
}

function padAlign(align: MdAlign[], colCount: number): MdAlign[] {
  const a = align.slice(0, colCount)
  while (a.length < colCount) {
    a.push(null)
  }
  return a
}
