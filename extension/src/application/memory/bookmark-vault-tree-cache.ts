import type { BookmarkVaultIndex } from '@/core/memory/bookmark-vault-index'

/** SW 侧最近一次构建的索引与 hash，供 unchanged 短路。 */
let lastBuiltIndex: BookmarkVaultIndex | null = null
let lastBuiltHash: string | null = null

export function rememberBookmarkVaultTreeBuild(
  index: BookmarkVaultIndex,
  structureHash: string
): void {
  lastBuiltIndex = index
  lastBuiltHash = structureHash
}

export function getLastBuiltBookmarkVaultTree(): {
  index: BookmarkVaultIndex
  structureHash: string
} | null {
  if (!lastBuiltIndex || !lastBuiltHash) {
    return null
  }
  return { index: lastBuiltIndex, structureHash: lastBuiltHash }
}

export function invalidateBookmarkVaultTreeCache(): void {
  lastBuiltIndex = null
  lastBuiltHash = null
}
