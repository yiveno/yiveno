import { buildImportDedupeKey } from '@/core/import/dedupe-key'
import type { ImportCandidate } from '@/core/import/import-candidate'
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

/** 正文前五行的 Source / 来源 显式行。 */
function sourceFromExplicitLines(body: string): string | undefined {
  const lines = body.split(/\r?\n/).slice(0, 5)
  for (const line of lines) {
    const m = line.match(/^(?:Source|来源)\s*[:：]\s*(.+)$/i)
    if (m?.[1]) {
      return m[1].trim()
    }
  }
  return undefined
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

/** 行尾 #tag（不强挖正文）。 */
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

function pickSourceUrl(fields: FrontmatterFields, body: string): string | undefined {
  const fromFm = fields.url ?? fields.link ?? fields.source
  if (fromFm?.trim()) {
    return fromFm.trim()
  }
  return sourceFromExplicitLines(body)
}

export function parseMarkdownImport(text: string, originPath: string): ImportCandidate | null {
  const trimmed = text.trim()
  if (!trimmed) {
    return null
  }
  const { fields, body } = parseSimpleFrontmatter(trimmed)
  const content = body.trim() || trimmed
  if (content.length > IMPORT_MAX_TEXT_CHARS) {
    return null
  }
  const title = fields.title?.trim() || firstH1(body) || fileStem(originPath) || undefined
  const sourceUrl = pickSourceUrl(fields, body)
  const fmTags = fields.tags ?? []
  const bodyTags = hashtagsFromBody(body)
  const tags = [...new Set([...fmTags, ...bodyTags])]
  const note = fields.author?.trim() ? `author: ${fields.author.trim()}` : undefined
  const createdAt = parseCreatedAt(fields)
  return {
    ...(title ? { title } : {}),
    text: content,
    ...(sourceUrl ? { sourceUrl } : {}),
    ...(note ? { note } : {}),
    tags,
    ...(createdAt ? { createdAt } : {}),
    originPath,
    dedupeKey: buildImportDedupeKey(content, sourceUrl)
  }
}
