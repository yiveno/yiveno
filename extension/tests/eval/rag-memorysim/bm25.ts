/**
 * 轻量 BM25（RAG-Strong 稀疏臂）。
 */

export type Bm25Index = {
  docIds: string[]
  avgDl: number
  docLen: number[]
  /** term → docIndex → tf */
  postings: Map<string, Map<number, number>>
  df: Map<string, number>
  n: number
}

function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .split(/\s+/)
    .filter(t => t.length >= 2)
}

export function buildBm25Index(docs: readonly { id: string; text: string }[]): Bm25Index {
  const docIds: string[] = []
  const docLen: number[] = []
  const postings = new Map<string, Map<number, number>>()
  const df = new Map<string, number>()
  let totalLen = 0
  docs.forEach((doc, docIndex) => {
    docIds.push(doc.id)
    const toks = tokenize(doc.text)
    docLen.push(toks.length)
    totalLen += toks.length
    const tf = new Map<string, number>()
    for (const t of toks) tf.set(t, (tf.get(t) ?? 0) + 1)
    for (const [term, count] of tf) {
      let row = postings.get(term)
      if (!row) {
        row = new Map()
        postings.set(term, row)
      }
      row.set(docIndex, count)
      df.set(term, (df.get(term) ?? 0) + 1)
    }
  })
  return {
    docIds,
    avgDl: docs.length === 0 ? 0 : totalLen / docs.length,
    docLen,
    postings,
    df,
    n: docs.length
  }
}

export function bm25Search(
  index: Bm25Index,
  query: string,
  limit: number,
  k1 = 1.2,
  b = 0.75
): { id: string; score: number }[] {
  const qTerms = [...new Set(tokenize(query))]
  const scores = new Map<number, number>()
  for (const term of qTerms) {
    const df = index.df.get(term) ?? 0
    if (df === 0) continue
    const idf = Math.log(1 + (index.n - df + 0.5) / (df + 0.5))
    const posting = index.postings.get(term)
    if (!posting) continue
    for (const [docIndex, tf] of posting) {
      const dl = index.docLen[docIndex] ?? 0
      const denom = tf + k1 * (1 - b + b * (dl / Math.max(1e-9, index.avgDl)))
      const add = idf * ((tf * (k1 + 1)) / Math.max(1e-9, denom))
      scores.set(docIndex, (scores.get(docIndex) ?? 0) + add)
    }
  }
  return [...scores.entries()]
    .sort((left, right) => right[1] - left[1])
    .slice(0, Math.max(0, limit))
    .map(([docIndex, score]) => ({ id: index.docIds[docIndex]!, score }))
}
