export interface LocateExcerptQuery {
  readonly selectedText: string
  readonly contextBefore?: string
  readonly contextAfter?: string
}

export interface ExcerptTextMatch {
  readonly rawStart: number
  readonly rawEnd: number
  readonly matchCount: number
  readonly score: number
}

interface NormalizedTextMap {
  readonly normalized: string
  readonly rawStartMap: number[]
  readonly rawEndMap: number[]
}

const WHITESPACE_RE = /\s/
const CONTEXT_WINDOW_MIN = 120
const CONTEXT_BIGRAM_SLICE = 80
const CONTEXT_WINDOW_BIGRAM_SLICE = 120

export function normalizeTextWithRawMap(raw: string): NormalizedTextMap {
  const chars: string[] = []
  const rawStartMap: number[] = []
  const rawEndMap: number[] = []

  let index = 0
  const length = raw.length

  while (index < length && WHITESPACE_RE.test(raw[index]!)) {
    index += 1
  }

  while (index < length) {
    const ch = raw[index]!
    if (WHITESPACE_RE.test(ch)) {
      const wsStart = index
      while (index < length && WHITESPACE_RE.test(raw[index]!)) {
        index += 1
      }
      if (index < length) {
        chars.push(' ')
        rawStartMap.push(wsStart)
        rawEndMap.push(index)
      }
    } else {
      chars.push(ch)
      rawStartMap.push(index)
      rawEndMap.push(index + 1)
      index += 1
    }
  }

  return {
    normalized: chars.join(''),
    rawStartMap,
    rawEndMap
  }
}

export function normalizeSearchText(text: string): string {
  return text.replace(/\s+/g, ' ').trim()
}

function findAllOccurrences(haystack: string, needle: string): number[] {
  if (!needle) return []
  const hits: number[] = []
  let fromIndex = 0
  while (fromIndex <= haystack.length - needle.length) {
    const idx = haystack.indexOf(needle, fromIndex)
    if (idx === -1) break
    hits.push(idx)
    fromIndex = idx + 1
  }
  return hits
}

function commonSuffixLength(a: string, b: string): number {
  let i = a.length - 1
  let j = b.length - 1
  let count = 0
  while (i >= 0 && j >= 0 && a[i] === b[j]) {
    count += 1
    i -= 1
    j -= 1
  }
  return count
}

function commonPrefixLength(a: string, b: string): number {
  const limit = Math.min(a.length, b.length)
  let count = 0
  while (count < limit && a[count] === b[count]) {
    count += 1
  }
  return count
}

function countBigramOverlap(needle: string, windowText: string): number {
  if (needle.length < 2 || windowText.length < 2) {
    return needle.length === 1 && windowText.includes(needle) ? 1 : 0
  }
  const windowBigrams = new Map<string, number>()
  for (let i = 0; i < windowText.length - 1; i += 1) {
    const bg = windowText.slice(i, i + 2)
    windowBigrams.set(bg, (windowBigrams.get(bg) ?? 0) + 1)
  }
  let overlap = 0
  for (let i = 0; i < needle.length - 1; i += 1) {
    const bg = needle.slice(i, i + 2)
    const remaining = windowBigrams.get(bg) ?? 0
    if (remaining > 0) {
      overlap += 1
      windowBigrams.set(bg, remaining - 1)
    }
  }
  return overlap
}

function scoreContextBefore(
  normalizedHaystack: string,
  matchStart: number,
  normalizedBefore: string
): number {
  if (!normalizedBefore) return 0
  const windowLen = Math.max(normalizedBefore.length * 2, CONTEXT_WINDOW_MIN)
  const rawWindow = normalizedHaystack.slice(Math.max(0, matchStart - windowLen), matchStart)
  const trimmedWindow = rawWindow.trimEnd()
  const suffixLen = commonSuffixLength(trimmedWindow, normalizedBefore)
  const needleTail = normalizedBefore.slice(-CONTEXT_BIGRAM_SLICE)
  const windowTail = trimmedWindow.slice(-CONTEXT_WINDOW_BIGRAM_SLICE)
  const bigramOverlap = countBigramOverlap(needleTail, windowTail)
  return suffixLen * 3 + bigramOverlap
}

function scoreContextAfter(
  normalizedHaystack: string,
  matchEnd: number,
  normalizedAfter: string
): number {
  if (!normalizedAfter) return 0
  const windowLen = Math.max(normalizedAfter.length * 2, CONTEXT_WINDOW_MIN)
  const rawWindow = normalizedHaystack.slice(
    matchEnd,
    Math.min(normalizedHaystack.length, matchEnd + windowLen)
  )
  const trimmedWindow = rawWindow.trimStart()
  const prefixLen = commonPrefixLength(trimmedWindow, normalizedAfter)
  const needleHead = normalizedAfter.slice(0, CONTEXT_BIGRAM_SLICE)
  const windowHead = trimmedWindow.slice(0, CONTEXT_WINDOW_BIGRAM_SLICE)
  const bigramOverlap = countBigramOverlap(needleHead, windowHead)
  return prefixLen * 3 + bigramOverlap
}

export function locateExcerptInRawText(
  rawText: string,
  query: LocateExcerptQuery
): ExcerptTextMatch | null {
  const needle = normalizeSearchText(query.selectedText)
  if (!needle) return null

  const { normalized, rawStartMap, rawEndMap } = normalizeTextWithRawMap(rawText)
  if (!normalized) return null

  const hits = findAllOccurrences(normalized, needle)
  if (hits.length === 0) return null

  let bestHit = hits[0]!
  let bestScore = hits.length === 1 ? 1 : -1

  if (hits.length > 1) {
    const normalizedBefore = query.contextBefore ? normalizeSearchText(query.contextBefore) : ''
    const normalizedAfter = query.contextAfter ? normalizeSearchText(query.contextAfter) : ''

    for (const hitStart of hits) {
      const hitEnd = hitStart + needle.length
      const score =
        scoreContextBefore(normalized, hitStart, normalizedBefore) +
        scoreContextAfter(normalized, hitEnd, normalizedAfter)
      if (score > bestScore) {
        bestScore = score
        bestHit = hitStart
      }
    }
  }

  const rawStart = rawStartMap[bestHit]
  const rawEnd = rawEndMap[bestHit + needle.length - 1]
  if (rawStart === undefined || rawEnd === undefined) return null

  return {
    rawStart,
    rawEnd,
    matchCount: hits.length,
    score: bestScore
  }
}
