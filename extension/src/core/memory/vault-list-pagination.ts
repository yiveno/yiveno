/**
 * 金库列表 / 检索命中集的 offset 分页切片。
 * 纯函数：便于单测证明「分页并集 = 全集、不重不漏」。
 */
export function sliceVaultPage<T>(items: readonly T[], offset: number, limit: number): T[] {
  const safeOffset = Math.max(0, offset)
  const safeLimit = Math.max(0, limit)
  return items.slice(safeOffset, safeOffset + safeLimit)
}

/**
 * 将多页切片按序拼接；用于验收「已加载并集 = 全集前缀」。
 */
export function concatVaultPages<T>(pages: readonly (readonly T[])[]): T[] {
  const out: T[] = []
  for (const page of pages) {
    out.push(...page)
  }
  return out
}

/**
 * 按页切完整集；页大小为 pageSize，末页可短。
 */
export function paginateVaultItems<T>(items: readonly T[], pageSize: number): T[][] {
  const size = Math.max(1, pageSize)
  const pages: T[][] = []
  for (let offset = 0; offset < items.length; offset += size) {
    pages.push(sliceVaultPage(items, offset, size))
  }
  return pages
}
