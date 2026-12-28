import { buildImportDedupeKey } from '@/core/import/dedupe-key'
import type { ImportCandidate, ImportSkippedEntry } from '@/core/import/import-candidate'
import { IMPORT_MAX_TEXT_CHARS } from '@/core/import/import-limits'

type FrontmatterFields = {
  title?: string | undefined
  url?: string | undefined
  source?: string | undefined
  link?: string | undefined
  created?: string | undefined
  date?: string | undefined
  tags?: string[] | undefined
  author?: string | undefined
}

export type MarkdownImportResult = {
  candidates: ImportCandidate[]
  skipped: ImportSkippedEntry[]
}

/** 节草稿：标题节合并 / 无标题时的引用块或列表组 */
export type MarkdownSectionDraft = {
  title?: string | undefined
  /** 正文（引用去 `>`；列表组保留标记） */
  body: string
  sourceUrl?: string | undefined
  originIndex: number
}

/** 简单 frontmatter key-value（无 YAML 库）。 */
function parseSimpleFrontmatter(raw: string): { fields: FrontmatterFields; body: string } {
  const match = raw.match(/^\uFEFF?---\r?\n([\s\S]*?)\r?\n---\r?\n([\s\S]*)$/)
  if (!match) {
    return { fields: {}, body: raw }
  }
  const block = match[1] ?? ''
  const body = match[2] ?? ''
  const fields: FrontmatterFields = {}
  for (const line of block.split(/\r?\n/)) {
    const kv = line.match(/^([a-zA-Z_][\w-]*)\s*:\s*(.*)$/)
    if (!kv) {
      continue
    }
    const key = kv[1]!.toLowerCase()
    let value = (kv[2] ?? '').trim()
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1)
    }
    switch (key) {
      case 'title':
        fields.title = value
        break
      case 'url':
        fields.url = value
        break
      case 'source':
        fields.source = value
        break
      case 'link':
        fields.link = value
        break
      case 'created':
        fields.created = value
        break
      case 'date':
        fields.date = value
        break
      case 'author':
        fields.author = value
        break
      case 'tags': {
        const tagPart = value.replace(/^\[|\]$/g, '')
        fields.tags = tagPart
          .split(/[,，]/)
          .map(t => t.trim().replace(/^['"]|['"]$/g, ''))
          .filter(Boolean)
        break
      }
      default:
        break
    }
  }
  return { fields, body }
}

function firstH1(markdown: string): string | undefined {
  const m = markdown.match(/^#\s+(.+)$/m)
  return m?.[1]?.trim()
}

function fileStem(path: string): string {
  const base = path.split(/[/\\]/).pop() ?? path
  return base.replace(/\.(md|markdown)$/i, '')
}

function parseCreatedAt(fields: FrontmatterFields): string | undefined {
  const raw = fields.created ?? fields.date
  if (!raw?.trim()) {
    return undefined
  }
  const ms = Date.parse(raw)
  if (Number.isNaN(ms)) {
    return undefined
  }
  return new Date(ms).toISOString()
}

function hashtagsFromBody(body: string): string[] {
  const tags = new Set<string>()
  for (const line of body.split(/\r?\n/)) {
    const matches = line.matchAll(/(?:^|\s)#([\p{L}\p{N}_-]+)/gu)
    for (const m of matches) {
      if (m[1]) {
        tags.add(m[1])
      }
    }
  }
  return [...tags]
}

function fmSourceUrl(fields: FrontmatterFields): string | undefined {
  const fromFm = fields.url ?? fields.link ?? fields.source
  return fromFm?.trim() || undefined
}

const HEADING_RE = /^(#{1,6})\s+(.+?)\s*$/
const HR_RE = /^(?:\*{3,}|-{3,}|_{3,})\s*$/
const LIST_RE = /^(?:[-*+]|\d+[.)])\s+\S/
const QUOTE_RE = /^>\s?/
const SOURCE_LINE_RE = /^(?:Source|来源)\s*[:：]\s*(.+)$/i
const LIST_CONT_RE = /^\s{2,}\S/

function isHeadingLine(line: string): boolean {
  return HEADING_RE.test(line)
}

function isHrLine(line: string): boolean {
  return HR_RE.test(line.trim())
}

function isListItemLine(line: string): boolean {
  return LIST_RE.test(line.trimStart())
}

function isQuoteLine(line: string): boolean {
  return QUOTE_RE.test(line)
}

function parseSourceLine(line: string): string | undefined {
  const m = line.trim().match(SOURCE_LINE_RE)
  return m?.[1]?.trim() || undefined
}

function stripQuotePrefix(line: string): string {
  return line.replace(/^>\s?/, '')
}

/** 是否含可按节拆的结构；无则整文件一条。 */
export function markdownBodyHasStructure(body: string): boolean {
  for (const line of body.split(/\r?\n/)) {
    if (isHeadingLine(line) || isHrLine(line) || isListItemLine(line) || isQuoteLine(line)) {
      return true
    }
  }
  return false
}

type RawBlock =
  { kind: 'headed'; title: string; lines: string[] } | { kind: 'untitled'; lines: string[] }

/** 按标题 / 分隔线切原始块（同节内容暂不拆）。 */
export function splitMarkdownRawBlocks(body: string): RawBlock[] {
  const lines = body.split(/\r?\n/)
  const blocks: RawBlock[] = []
  let untitled: string[] = []
  let headed: { title: string; lines: string[] } | null = null

  const flushUntitled = (): void => {
    if (untitled.some(l => l.trim())) {
      blocks.push({ kind: 'untitled', lines: untitled })
    }
    untitled = []
  }

  const flushHeaded = (): void => {
    if (headed) {
      blocks.push({ kind: 'headed', title: headed.title, lines: headed.lines })
      headed = null
    }
  }

  for (const line of lines) {
    if (isHrLine(line)) {
      flushHeaded()
      flushUntitled()
      continue
    }
    const hm = line.match(HEADING_RE)
    if (hm) {
      flushHeaded()
      flushUntitled()
      headed = { title: (hm[2] ?? '').trim(), lines: [] }
      continue
    }
    if (headed) {
      headed.lines.push(line)
    } else {
      untitled.push(line)
    }
  }
  flushHeaded()
  flushUntitled()
  return blocks
}

function materializeHeadedSection(
  title: string,
  lines: string[],
  originIndex: number
): MarkdownSectionDraft | 'empty' {
  const quoteLines: string[] = []
  const proseLines: string[] = []
  let sourceUrl: string | undefined
  for (const line of lines) {
    const src = parseSourceLine(line)
    if (src) {
      sourceUrl = src
      continue
    }
    if (isQuoteLine(line)) {
      quoteLines.push(stripQuotePrefix(line))
      continue
    }
    if (line.trim()) {
      proseLines.push(line)
    }
  }
  const body = (quoteLines.length > 0 ? quoteLines : proseLines).join('\n').trim()
  if (!body) {
    return 'empty'
  }
  return {
    title: title || undefined,
    body,
    ...(sourceUrl ? { sourceUrl } : {}),
    originIndex
  }
}

/** 无标题块：引用块 / 列表组各成一条；松散文合并一条（若有）。 */
function materializeUntitledBlock(
  lines: string[],
  startIndex: number
): { drafts: MarkdownSectionDraft[]; nextIndex: number; emptyIndexes: number[] } {
  const drafts: MarkdownSectionDraft[] = []
  const emptyIndexes: number[] = []
  let i = 0
  let originIndex = startIndex
  const proseBuf: string[] = []

  const flushProse = (): void => {
    const body = proseBuf.join('\n').trim()
    proseBuf.length = 0
    if (!body) {
      return
    }
    drafts.push({ body, originIndex })
    originIndex += 1
  }

  const markEmpty = (): void => {
    emptyIndexes.push(originIndex)
    originIndex += 1
  }

  while (i < lines.length) {
    const line = lines[i]!
    if (!line.trim()) {
      i += 1
      continue
    }
    const srcOnly = parseSourceLine(line)
    if (srcOnly && !isQuoteLine(line) && !isListItemLine(line)) {
      // 孤立来源行无正文 → 空失败
      markEmpty()
      i += 1
      continue
    }
    if (isQuoteLine(line)) {
      flushProse()
      const quoteBody: string[] = []
      let sourceUrl: string | undefined
      while (i < lines.length && (isQuoteLine(lines[i]!) || !lines[i]!.trim())) {
        const q = lines[i]!
        if (!q.trim()) {
          i += 1
          continue
        }
        quoteBody.push(stripQuotePrefix(q))
        i += 1
      }
      // 引用后紧跟来源行并入本条
      if (i < lines.length) {
        const maybeSrc = parseSourceLine(lines[i]!)
        if (maybeSrc) {
          sourceUrl = maybeSrc
          i += 1
        }
      }
      const body = quoteBody.join('\n').trim()
      if (!body) {
        markEmpty()
        continue
      }
      const titleGuess = body.split(/\r?\n/)[0]?.trim()
      drafts.push({
        ...(titleGuess
          ? { title: titleGuess.length > 80 ? `${titleGuess.slice(0, 77)}…` : titleGuess }
          : {}),
        body,
        ...(sourceUrl ? { sourceUrl } : {}),
        originIndex
      })
      originIndex += 1
      continue
    }
    if (isListItemLine(line)) {
      flushProse()
      const listLines: string[] = []
      let sourceUrl: string | undefined
      while (i < lines.length) {
        const cur = lines[i]!
        if (isListItemLine(cur) || LIST_CONT_RE.test(cur) || !cur.trim()) {
          if (cur.trim()) {
            listLines.push(cur.trimStart())
          }
          i += 1
          continue
        }
        const maybeSrc = parseSourceLine(cur)
        if (maybeSrc) {
          sourceUrl = maybeSrc
          i += 1
        }
        break
      }
      const body = listLines.join('\n').trim()
      if (!body) {
        markEmpty()
        continue
      }
      const firstItem = body
        .split(/\r?\n/)[0]
        ?.replace(/^(?:[-*+]|\d+[.)])\s+/, '')
        .trim()
      drafts.push({
        ...(firstItem
          ? { title: firstItem.length > 80 ? `${firstItem.slice(0, 77)}…` : firstItem }
          : {}),
        body,
        ...(sourceUrl ? { sourceUrl } : {}),
        originIndex
      })
      originIndex += 1
      continue
    }
    proseBuf.push(line)
    i += 1
  }
  flushProse()
  return { drafts, nextIndex: originIndex, emptyIndexes }
}

/**
 * 按节拆：标题节内 标题+引用正文+来源行 合并一条；
 * 无标题时引用块/列表组为条目。空节以占位计入调用方 skipped。
 */
export function splitMarkdownSectionsByHeading(body: string): {
  drafts: MarkdownSectionDraft[]
  emptyOriginIndexes: number[]
} {
  const blocks = splitMarkdownRawBlocks(body)
  const drafts: MarkdownSectionDraft[] = []
  const emptyOriginIndexes: number[] = []
  let originIndex = 0

  for (const block of blocks) {
    if (block.kind === 'headed') {
      const result = materializeHeadedSection(block.title, block.lines, originIndex)
      if (result === 'empty') {
        emptyOriginIndexes.push(originIndex)
      } else {
        drafts.push(result)
      }
      originIndex += 1
      continue
    }
    const untitled = materializeUntitledBlock(block.lines, originIndex)
    drafts.push(...untitled.drafts)
    emptyOriginIndexes.push(...untitled.emptyIndexes)
    originIndex = untitled.nextIndex
  }

  return { drafts, emptyOriginIndexes }
}

/** @deprecated 兼容旧名：改为按节拆后的正文草稿 body 列表（测试迁移用） */
export function splitMarkdownBodyByStructure(body: string): string[] {
  return splitMarkdownSectionsByHeading(body).drafts.map(d => d.body)
}

function buildCandidateFromDraft(
  draft: MarkdownSectionDraft,
  originPath: string,
  fmSource: string | undefined,
  sharedCreatedAt: string | undefined,
  sharedNote: string | undefined,
  fmTags: string[],
  isSingle: boolean,
  singleDocTitle: string | undefined
): ImportCandidate {
  const path = isSingle ? originPath : `${originPath}#${draft.originIndex + 1}`
  const sourceUrl = draft.sourceUrl ?? fmSource
  const bodyTags = hashtagsFromBody(draft.body)
  const tags = [...new Set([...fmTags, ...bodyTags])]
  const stem = fileStem(originPath)
  const title = isSingle
    ? singleDocTitle || draft.title || firstH1(draft.body) || stem || undefined
    : draft.title || `${stem}#${draft.originIndex + 1}`
  return {
    ...(title ? { title } : {}),
    text: draft.body,
    ...(sourceUrl ? { sourceUrl } : {}),
    ...(sharedNote ? { note: sharedNote } : {}),
    tags,
    ...(sharedCreatedAt ? { createdAt: sharedCreatedAt } : {}),
    originPath: path,
    dedupeKey: buildImportDedupeKey(draft.body, sourceUrl)
  }
}

/**
 * Markdown 导入：无结构整文件一条；有结构按节拆（标题=标题、引用=正文、来源行=来源）。
 * 空节 → skipped.empty；超长节 → skipped.too_large。
 */
export function parseMarkdownImport(text: string, originPath: string): MarkdownImportResult {
  const trimmed = text.trim()
  if (!trimmed) {
    return { candidates: [], skipped: [] }
  }
  const { fields, body } = parseSimpleFrontmatter(trimmed)
  const content = body.trim() || trimmed
  const fmSource = fmSourceUrl(fields)
  const fmTags = fields.tags ?? []
  const note = fields.author?.trim() ? `author: ${fields.author.trim()}` : undefined
  const createdAt = parseCreatedAt(fields)
  const singleDocTitle = fields.title?.trim() || undefined
  const skipped: ImportSkippedEntry[] = []
  const candidates: ImportCandidate[] = []

  const structured = markdownBodyHasStructure(content)
  if (!structured) {
    if (content.length >= IMPORT_MAX_TEXT_CHARS) {
      return { candidates: [], skipped: [{ path: originPath, reason: 'too_large' }] }
    }
    // 无结构：仍吃前五行 Source/来源
    let sourceUrl = fmSource
    const bodyLines: string[] = []
    for (const line of content.split(/\r?\n/)) {
      const src = parseSourceLine(line)
      if (src && bodyLines.length < 5) {
        sourceUrl = sourceUrl ?? src
        continue
      }
      bodyLines.push(line)
    }
    const textBody = bodyLines.join('\n').trim() || content
    candidates.push(
      buildCandidateFromDraft(
        { body: textBody, originIndex: 0, ...(sourceUrl ? { sourceUrl } : {}) },
        originPath,
        undefined,
        createdAt,
        note,
        fmTags,
        true,
        singleDocTitle
      )
    )
    return { candidates, skipped }
  }

  const { drafts, emptyOriginIndexes } = splitMarkdownSectionsByHeading(content)
  for (const emptyIdx of emptyOriginIndexes) {
    skipped.push({ path: `${originPath}#${emptyIdx + 1}`, reason: 'empty' })
  }
  for (const draft of drafts) {
    if (draft.body.length >= IMPORT_MAX_TEXT_CHARS) {
      skipped.push({ path: `${originPath}#${draft.originIndex + 1}`, reason: 'too_large' })
      continue
    }
    candidates.push(
      buildCandidateFromDraft(
        draft,
        originPath,
        fmSource,
        createdAt,
        note,
        fmTags,
        false,
        singleDocTitle
      )
    )
  }

  return { candidates, skipped }
}
