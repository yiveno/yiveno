import { buildImportDedupeKey } from '@/core/import/dedupe-key'
import type { ImportCandidate } from '@/core/import/import-candidate'
import { IMPORT_MAX_TEXT_CHARS } from '@/core/import/import-limits'

type ColumnRole = 'title' | 'text' | 'url' | 'note' | 'created' | 'tags' | 'ignore'

const HEADER_SYNONYMS: Record<ColumnRole, readonly string[]> = {
  title: ['title', 'name', 'heading', '标题', '名称'],
  text: ['content', 'text', 'body', 'excerpt', 'highlight', '正文', '内容', '摘录'],
  url: ['url', 'link', 'source', '链接', '来源'],
  note: ['note', 'comment', 'annotation', '批注', '备注'],
  created: ['created', 'date', 'time', '时间', '日期'],
  tags: ['tags', 'labels', '标签'],
  ignore: []
}

function normalizeHeaderCell(cell: string): string {
  return cell.trim().toLowerCase()
}

function mapHeaderToRole(header: string): ColumnRole | null {
  const key = normalizeHeaderCell(header)
  for (const [role, words] of Object.entries(HEADER_SYNONYMS) as Array<
    [ColumnRole, readonly string[]]
  >) {
    if (role === 'ignore') {
      continue
    }
    if (words.some(w => w === key)) {
      return role
    }
  }
  return null
}

/** RFC 风格 CSV 行解析（支持引号内逗号与换行）。 */
export function parseCsvRecords(text: string, delimiter: string): string[][] {
  const rows: string[][] = []
  let row: string[] = []
  let field = ''
  let inQuotes = false

  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i]!
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"'
          i += 1
        } else {
          inQuotes = false
        }
      } else {
        field += ch
      }
      continue
    }
    if (ch === '"') {
      inQuotes = true
      continue
    }
    if (ch === delimiter) {
      row.push(field)
      field = ''
      continue
    }
    if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') {
        i += 1
      }
      row.push(field)
      field = ''
      if (row.some(c => c.trim().length > 0)) {
        rows.push(row)
      }
      row = []
      continue
    }
    field += ch
  }
  row.push(field)
  if (row.some(c => c.trim().length > 0)) {
    rows.push(row)
  }
  return rows
}

export function sniffCsvDelimiter(text: string): string {
  const sample = text.slice(0, 4096)
  const lines = sample.split(/\r?\n/).filter(l => l.trim().length > 0)
  const first = lines[0] ?? sample
  const scores: Array<{ delim: string; count: number }> = [
    { delim: ',', count: (first.match(/,/g) ?? []).length },
    { delim: '\t', count: (first.match(/\t/g) ?? []).length },
    { delim: ';', count: (first.match(/;/g) ?? []).length }
  ]
  scores.sort((a, b) => b.count - a.count)
  return scores[0]?.count ? scores[0].delim : ','
}

function looksLikeUrl(value: string): boolean {
  const v = value.trim()
  return /^https?:\/\//i.test(v) || /^www\./i.test(v)
}

function inferRolesFromRow(values: readonly string[]): ColumnRole[] {
  const roles: ColumnRole[] = values.map(() => 'ignore')
  let urlIdx = -1
  let longestIdx = -1
  let longestLen = 0
  values.forEach((cell, idx) => {
    if (looksLikeUrl(cell) && urlIdx < 0) {
      urlIdx = idx
    }
    const len = cell.trim().length
    if (len > longestLen) {
      longestLen = len
      longestIdx = idx
    }
  })
  if (urlIdx >= 0) {
    roles[urlIdx] = 'url'
  }
  if (longestIdx >= 0) {
    roles[longestIdx] = 'text'
  }
  return roles
}

function splitTags(raw: string): string[] {
  return raw
    .split(/[,，;；|]/)
    .map(t => t.trim())
    .filter(Boolean)
}

function rowToCandidate(
  values: readonly string[],
  roles: readonly ColumnRole[],
  originPath: string,
  rowIndex: number
): ImportCandidate | null {
  const pick = (role: ColumnRole): string | undefined => {
    const idx = roles.indexOf(role)
    if (idx < 0) {
      return undefined
    }
    const v = values[idx]?.trim()
    return v || undefined
  }
  let text = pick('text')
  const title = pick('title')
  const url = pick('url')
  const note = pick('note')
  const createdRaw = pick('created')
  const tagsRaw = pick('tags')
  if (!text) {
    const parts = [title, url].filter(Boolean)
    if (parts.length === 0) {
      return null
    }
    text = parts.join('\n')
  }
  if (text.length >= IMPORT_MAX_TEXT_CHARS) {
    return null
  }
  const tags = tagsRaw ? splitTags(tagsRaw) : []
  let createdAt: string | undefined
  if (createdRaw) {
    const ms = Date.parse(createdRaw)
    if (!Number.isNaN(ms)) {
      createdAt = new Date(ms).toISOString()
    }
  }
  const path = `${originPath}#row${rowIndex + 1}`
  return {
    ...(title ? { title } : {}),
    text,
    ...(url ? { sourceUrl: url } : {}),
    ...(note ? { note } : {}),
    tags,
    ...(createdAt ? { createdAt } : {}),
    originPath: path,
    dedupeKey: buildImportDedupeKey(text, url)
  }
}

function buildCandidatesFromTable(
  rows: string[][],
  originPath: string,
  hasHeader: boolean
): ImportCandidate[] {
  if (rows.length === 0) {
    return []
  }
  let dataRows = rows
  let roles: ColumnRole[] = []
  if (hasHeader) {
    const header = rows[0] ?? []
    roles = header.map(h => mapHeaderToRole(h) ?? 'ignore')
    dataRows = rows.slice(1)
  } else {
    roles = inferRolesFromRow(rows[0] ?? [])
  }
  const candidates: ImportCandidate[] = []
  dataRows.forEach((values, idx) => {
    const c = rowToCandidate(values, roles, originPath, idx)
    if (c) {
      candidates.push(c)
    }
  })
  return candidates
}

function rowLooksLikeHeader(row: readonly string[]): boolean {
  return row.some(cell => mapHeaderToRole(cell) != null)
}

export function parseCsvImport(text: string, originPath: string): ImportCandidate[] {
  const delimiter = sniffCsvDelimiter(text)
  const rows = parseCsvRecords(text, delimiter)
  if (rows.length === 0) {
    return []
  }
  const hasHeader = rowLooksLikeHeader(rows[0] ?? [])
  return buildCandidatesFromTable(rows, originPath, hasHeader)
}

function findLargestObjectArray(
  value: unknown,
  depth: number
): Array<Record<string, unknown>> | null {
  if (depth > 3) {
    return null
  }
  if (Array.isArray(value)) {
    if (value.every(v => typeof v === 'string')) {
      return null
    }
    const objectRows = value.filter(
      (v): v is Record<string, unknown> => typeof v === 'object' && v != null && !Array.isArray(v)
    )
    if (objectRows.length === value.length && objectRows.length > 0) {
      return objectRows
    }
    let best: Array<Record<string, unknown>> | null = null
    for (const item of value) {
      const nested = findLargestObjectArray(item, depth + 1)
      if (nested && (!best || nested.length > best.length)) {
        best = nested
      }
    }
    return best
  }
  if (typeof value === 'object' && value != null) {
    let best: Array<Record<string, unknown>> | null = null
    for (const child of Object.values(value)) {
      const nested = findLargestObjectArray(child, depth + 1)
      if (nested && (!best || nested.length > best.length)) {
        best = nested
      }
    }
    return best
  }
  return null
}

function pickField(row: Record<string, unknown>, role: ColumnRole): string | undefined {
  for (const key of Object.keys(row)) {
    if (mapHeaderToRole(key) === role) {
      const v = row[key]
      if (typeof v === 'string' && v.trim()) {
        return v.trim()
      }
      if (typeof v === 'number' && Number.isFinite(v)) {
        return String(v)
      }
    }
  }
  return undefined
}

function objectRowToCandidate(
  row: Record<string, unknown>,
  originPath: string,
  index: number
): ImportCandidate | null {
  let text = pickField(row, 'text')
  const title = pickField(row, 'title')
  const url = pickField(row, 'url')
  const note = pickField(row, 'note')
  const createdRaw = pickField(row, 'created')
  const tagsField = pickField(row, 'tags')
  if (!text) {
    const parts = [title, url].filter(Boolean)
    if (parts.length === 0) {
      return null
    }
    text = parts.join('\n')
  }
  if (text.length >= IMPORT_MAX_TEXT_CHARS) {
    return null
  }
  const tags = tagsField ? splitTags(tagsField) : []
  let createdAt: string | undefined
  if (createdRaw) {
    const ms = Date.parse(createdRaw)
    if (!Number.isNaN(ms)) {
      createdAt = new Date(ms).toISOString()
    }
  }
  const path = `${originPath}#${index + 1}`
  return {
    ...(title ? { title } : {}),
    text,
    ...(url ? { sourceUrl: url } : {}),
    ...(note ? { note } : {}),
    tags,
    ...(createdAt ? { createdAt } : {}),
    originPath: path,
    dedupeKey: buildImportDedupeKey(text, url)
  }
}

export function parseJsonImport(text: string, originPath: string): ImportCandidate[] {
  let parsed: unknown
  try {
    parsed = JSON.parse(text) as unknown
  } catch {
    return []
  }
  if (Array.isArray(parsed) && parsed.every(v => typeof v === 'string')) {
    const candidates: ImportCandidate[] = []
    parsed.forEach((s, i) => {
      const line = s.trim()
      if (!line || line.length >= IMPORT_MAX_TEXT_CHARS) {
        return
      }
      candidates.push({
        text: line,
        tags: [],
        originPath: `${originPath}#${i + 1}`,
        dedupeKey: buildImportDedupeKey(line, undefined)
      })
    })
    return candidates
  }
  let rows: Array<Record<string, unknown>> | null = null
  if (Array.isArray(parsed)) {
    const objectRows = parsed.filter(
      (v): v is Record<string, unknown> => typeof v === 'object' && v != null && !Array.isArray(v)
    )
    if (objectRows.length > 0) {
      rows = objectRows
    }
  } else {
    rows = findLargestObjectArray(parsed, 0)
  }
  if (!rows || rows.length === 0) {
    return []
  }
  return rows
    .map((row, i) => objectRowToCandidate(row, originPath, i))
    .filter((c): c is ImportCandidate => c != null)
}
