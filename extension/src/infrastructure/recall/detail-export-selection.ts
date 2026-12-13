/** 切换 Detail export 多选（无条数上限）。Vault 编辑态与导出共用。 */
export function toggleDetailExportSelection(selected: Set<string>, id: string): Set<string> {
  const next = new Set(selected)
  if (next.has(id)) {
    next.delete(id)
    return next
  }
  next.add(id)
  return next
}
