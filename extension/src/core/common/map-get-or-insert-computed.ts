/**
 * Map.getOrInsertComputed 等价写法（不依赖原生 API；禁改 Map.prototype）。
 * 同 key 只 compute 一次，返回同一引用。
 */

export function mapGetOrInsertComputed<K, V>(map: Map<K, V>, key: K, compute: () => V): V {
  if (map.has(key)) {
    return map.get(key) as V
  }
  const created = compute()
  map.set(key, created)
  return created
}
