/**
 * 确定性 PRNG（mulberry32）与分层切分。
 */

export function mulberry32(seed: number): () => number {
  let t = seed >>> 0
  return () => {
    t += 0x6d2b79f5
    let r = Math.imul(t ^ (t >>> 15), 1 | t)
    r ^= r + Math.imul(r ^ (r >>> 7), 61 | r)
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296
  }
}

export function fnv1a(text: string): number {
  let h = 0x811c9dc5
  for (let i = 0; i < text.length; i += 1) {
    h ^= text.charCodeAt(i)
    h = Math.imul(h, 0x01000193)
  }
  return h >>> 0
}

export function seededRng(label: string, seed: number): () => number {
  return mulberry32(fnv1a(`${seed}::${label}`))
}

export function pickIndex(rng: () => number, length: number): number {
  return Math.floor(rng() * length) % Math.max(1, length)
}

export function shuffleInPlace<T>(items: T[], rng: () => number): T[] {
  for (let i = items.length - 1; i > 0; i -= 1) {
    const j = pickIndex(rng, i + 1)
    ;[items[i], items[j]] = [items[j]!, items[i]!]
  }
  return items
}

/** 70/30 分层：同层内打乱后前 70% 开发集。 */
export function split70_30<T>(items: readonly T[], rng: () => number): { dev: T[]; holdout: T[] } {
  const copy = shuffleInPlace([...items], rng)
  if (copy.length === 0) return { dev: [], holdout: [] }
  if (copy.length === 1) return { dev: copy, holdout: [] }
  const devCount = Math.max(1, Math.floor(copy.length * 0.7))
  return { dev: copy.slice(0, devCount), holdout: copy.slice(devCount) }
}
