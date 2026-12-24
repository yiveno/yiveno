/**
 * DEV-only：页面侧只读导出含 embedding 的真库快照并触发下载。
 * 复用 memoryItemRepository.listAllByOwnerId（默认 live）+ downloadTextFile；
 * 禁止 sendMessage 回传全库；禁止剥向量 / 回填 / enrichment。
 */

import type { DEV_EMBEDDING_SNAPSHOT_SCHEMA } from '@/infrastructure/debug/probe/assemble-dev-embedding-snapshot'
import {
  assembleDevEmbeddingSnapshot,
  devEmbeddingSnapshotFilename,
  type DevEmbeddingSnapshotCounts
} from '@/infrastructure/debug/probe/assemble-dev-embedding-snapshot'
import { downloadTextFile } from '@/infrastructure/browser/clipboard-and-download'
import { getCurrentOwnerId } from '@/infrastructure/identity/local-profile-service'
import { memoryItemRepository } from '@/infrastructure/indexeddb/memory-item-repository'
import { flowFail, flowOk, flowStart } from '@/infrastructure/logging/flow-log'

export type ExportDevEmbeddingSnapshotResult =
  | {
      ok: true
      filename: string
      schema: typeof DEV_EMBEDDING_SNAPSHOT_SCHEMA
      counts: DevEmbeddingSnapshotCounts
    }
  | { ok: false; error: string }

/**
 * 只读组装并下载 JSON。成功返回分计；失败返回错误文案（不抛给 UI 时由调用方展示）。
 */
export async function exportDevEmbeddingSnapshot(): Promise<ExportDevEmbeddingSnapshotResult> {
  if (!import.meta.env.DEV) {
    return { ok: false, error: '仅开发构建可用' }
  }
  const startedAt = flowStart('DevProbe', '导出含 embedding 真库快照')
  try {
    const ownerId = await getCurrentOwnerId()
    // 默认 includeDeleted=false → live；只读，不触发 backfill / embed
    const items = await memoryItemRepository.listAllByOwnerId(ownerId)
    const snapshot = assembleDevEmbeddingSnapshot({ ownerId, items })
    const filename = devEmbeddingSnapshotFilename()
    downloadTextFile({
      filename,
      content: JSON.stringify(snapshot),
      mimeType: 'application/json'
    })
    flowOk('DevProbe', '导出含 embedding 真库快照', startedAt, {
      ownerId,
      filename,
      ...snapshot.counts
    })
    return {
      ok: true,
      filename,
      schema: snapshot.schema,
      counts: snapshot.counts
    }
  } catch (error) {
    flowFail('DevProbe', '导出含 embedding 真库快照', startedAt, error)
    const message = error instanceof Error ? error.message : String(error)
    return { ok: false, error: message || '导出失败' }
  }
}
