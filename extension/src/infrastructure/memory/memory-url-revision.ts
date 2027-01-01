/**
 * SW 进程内 Memory URL 集合修订号（零依赖基础设施叶模块）。
 * 任意 MemoryItem 写入/软删/硬删/覆盖/迁桶时单调 +1，
 * 供全部 tab B 路互斥书签缓存按 `bookmarkStructureHash + memoryUrlRevision` 判定失效。
 */

let memoryUrlRevision = 0

/** 读取当前进程内 Memory URL 修订号。 */
export function getMemoryUrlRevision(): number {
  return memoryUrlRevision
}

/** 递增进程内 Memory URL 修订号并返回新值。 */
export function bumpMemoryUrlRevision(): number {
  memoryUrlRevision += 1
  return memoryUrlRevision
}
