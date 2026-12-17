/**
 * 分层抽样：可救池上限 200（按类型比例）、concrete 对照 100、负例全抽。
 * 确定性 RNG（mulberry32），seed 可复现。
 */

/**
 * @param {number} seed
 */
export function mulberry32(seed) {
  let t = seed >>> 0
  return function next() {
    t += 0x6d2b79f5
    let r = Math.imul(t ^ (t >>> 15), 1 | t)
    r ^= r + Math.imul(r ^ (r >>> 7), 61 | r)
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296
  }
}

/**
 * @template T
 * @param {T[]} arr
 * @param {number} k
 * @param {() => number} rng
 */
export function sampleWithoutReplacement(arr, k, rng) {
  if (k >= arr.length) return [...arr]
  const copy = [...arr]
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1))
    const tmp = copy[i]
    copy[i] = copy[j]
    copy[j] = tmp
  }
  return copy.slice(0, k)
}

/**
 * Fisher-Yates 置换：perm[呈现位] = 原始候选下标（0-based）。
 * @param {number} n
 * @param {() => number} rng
 * @returns {number[]}
 */
export function fisherYatesPerm(n, rng) {
  const perm = Array.from({ length: n }, (_, i) => i)
  for (let i = n - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1))
    const tmp = perm[i]
    perm[i] = perm[j]
    perm[j] = tmp
  }
  return perm
}

/**
 * 按 perm 重排数组（perm[i] = 原下标）。
 * @template T
 * @param {T[]} arr
 * @param {number[]} perm
 * @returns {T[]}
 */
export function applyPerm(arr, perm) {
  return perm.map(idx => arr[idx])
}

/**
 * 按类型比例抽可救池（超限时）。
 * @template {{ clueType: string }} T
 * @param {T[]} salvageable
 * @param {number} limit
 * @param {number} seed
 */
export function sampleSalvageableByType(salvageable, limit, seed) {
  if (salvageable.length <= limit) {
    return {
      selected: [...salvageable],
      sampled: false,
      byTypeRequested: {},
      byTypeGot: countByType(salvageable)
    }
  }

  const rng = mulberry32(seed)
  const byType = groupByType(salvageable)
  const types = Object.keys(byType).sort()
  const total = salvageable.length

  /** @type {Record<string, number>} */
  const byTypeRequested = {}
  let allocated = 0
  for (let i = 0; i < types.length; i += 1) {
    const t = types[i]
    if (i === types.length - 1) {
      byTypeRequested[t] = limit - allocated
    } else {
      const n = Math.floor((byType[t].length / total) * limit)
      byTypeRequested[t] = n
      allocated += n
    }
  }

  /** @type {T[]} */
  const selected = []
  /** @type {Record<string, number>} */
  const byTypeGot = {}
  for (const t of types) {
    const want = byTypeRequested[t] ?? 0
    const picked = sampleWithoutReplacement(byType[t], want, rng)
    byTypeGot[t] = picked.length
    selected.push(...picked)
  }

  // 若舍入导致不足 limit，从剩余池补
  if (selected.length < limit) {
    const selectedIds = new Set(selected.map(c => /** @type {any} */ (c).taskId))
    const rest = salvageable.filter(c => !selectedIds.has(/** @type {any} */ (c).taskId))
    const extra = sampleWithoutReplacement(rest, limit - selected.length, rng)
    for (const c of extra) {
      selected.push(c)
      const t = c.clueType
      byTypeGot[t] = (byTypeGot[t] ?? 0) + 1
    }
  }

  return { selected, sampled: true, byTypeRequested, byTypeGot }
}

/**
 * @template {{ clueType: string }} T
 * @param {T[]} items
 */
function groupByType(items) {
  /** @type {Record<string, T[]>} */
  const out = {}
  for (const item of items) {
    const t = item.clueType
    if (!out[t]) out[t] = []
    out[t].push(item)
  }
  return out
}

/**
 * @template {{ clueType: string }} T
 * @param {T[]} items
 */
function countByType(items) {
  /** @type {Record<string, number>} */
  const out = {}
  for (const item of items) {
    out[item.clueType] = (out[item.clueType] ?? 0) + 1
  }
  return out
}
