/**
 * Detail 首帧骨架分流（DEF-22）：
 * 仅读 URL `type`，不猜 IDB 条目类型——禁等数据再换脸。
 * `bookmark` → 书签壳；`excerpt` / `text_excerpt` → 摘录壳；缺省按摘录（主路径）。
 */

export type DetailSkeletonKind = 'bookmark' | 'excerpt'

/** 从 location.search 解析骨架壳类型。 */
export function readDetailSkeletonKindFromLocation(
  search: string = typeof window !== 'undefined' ? window.location.search : ''
): DetailSkeletonKind {
  const raw = new URLSearchParams(search.startsWith('?') ? search : `?${search}`)
    .get('type')
    ?.trim()
    .toLowerCase()
  if (raw === 'bookmark') {
    return 'bookmark'
  }
  // excerpt | text_excerpt | 缺省 → 摘录壳
  return 'excerpt'
}
