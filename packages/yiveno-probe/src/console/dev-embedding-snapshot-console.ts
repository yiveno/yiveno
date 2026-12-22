/**
 * Probe Console ↔ 扩展页：DEV 含 embedding 真库快照导出（宿主注入）。
 * 本包不直连 IndexedDB；扩展挂载壳 register 后 UI 才可点。
 */

export type DevEmbeddingSnapshotExportCounts = {
  total: number
  bookmarks: number
  excerpts: number
  missingEmbedding: number
}

export type DevEmbeddingSnapshotExportResult =
  | {
      ok: true
      filename: string
      schema: string
      counts: DevEmbeddingSnapshotExportCounts
    }
  | { ok: false; error: string }

export type DevEmbeddingSnapshotExporter = {
  exportSnapshot: () => Promise<DevEmbeddingSnapshotExportResult>
}

let exporter: DevEmbeddingSnapshotExporter | null = null

/** 扩展页挂载前注册：页面侧只读组装 + 下载。 */
export function registerDevEmbeddingSnapshotExporter(next: DevEmbeddingSnapshotExporter): void {
  exporter = next
}

/** Console 按钮触发；未注册时返回明示错误（不静默）。 */
export async function runDevEmbeddingSnapshotExport(): Promise<DevEmbeddingSnapshotExportResult> {
  if (exporter == null) {
    return { ok: false, error: '导出未接线：扩展页未注册 DEV embedding 快照导出器' }
  }
  return exporter.exportSnapshot()
}
