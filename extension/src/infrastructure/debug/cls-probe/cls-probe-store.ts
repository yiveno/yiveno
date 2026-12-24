/**
 * DEV CLS 探针：chrome.storage.session 读写。
 * 仅 import.meta.env.DEV 路径调用；生产构建应剔除引用方。
 */

import {
  CLS_PROBE_STORAGE_KEY,
  createEmptyClsProbeState,
  type ClsProbeState
} from '@/infrastructure/debug/cls-probe/cls-probe-aggregate'
import {
  readChromeStorageSession,
  writeChromeStorageSession
} from '@/infrastructure/storage/chrome-storage-session'

/** 轻量 schema：避免 Zod 进 DEV 探针热路径 */
const clsProbeStateSchema = {
  safeParse(
    raw: unknown
  ): { success: true; data: ClsProbeState } | { success: false; error: { issues: unknown[] } } {
    if (!raw || typeof raw !== 'object') {
      return { success: false, error: { issues: ['not_object'] } }
    }
    const bag = raw as Record<string, unknown>
    if (!Array.isArray(bag.entries) || typeof bag.cumulativeScore !== 'number') {
      return { success: false, error: { issues: ['shape'] } }
    }
    const entries: ClsProbeState['entries'] = []
    for (const item of bag.entries) {
      if (!item || typeof item !== 'object') {
        continue
      }
      const e = item as Record<string, unknown>
      if (
        typeof e.value !== 'number' ||
        typeof e.startTime !== 'number' ||
        typeof e.recordedAt !== 'number' ||
        typeof e.hadRecentInput !== 'boolean' ||
        typeof e.page !== 'string' ||
        !Array.isArray(e.sources)
      ) {
        continue
      }
      const documentId =
        typeof e.documentId === 'string' && e.documentId.length > 0 ? e.documentId : undefined
      const maxValue =
        typeof e.maxValue === 'number' && Number.isFinite(e.maxValue) ? e.maxValue : e.value
      const repeatCount =
        typeof e.repeatCount === 'number' && Number.isFinite(e.repeatCount) && e.repeatCount >= 1
          ? Math.floor(e.repeatCount)
          : 1
      const scoreSum =
        typeof e.scoreSum === 'number' && Number.isFinite(e.scoreSum) ? e.scoreSum : e.value
      entries.push({
        value: e.value,
        maxValue,
        repeatCount,
        scoreSum,
        startTime: e.startTime,
        recordedAt: e.recordedAt,
        hadRecentInput: e.hadRecentInput,
        page: e.page,
        sources: e.sources.filter((s): s is string => typeof s === 'string'),
        ...(documentId != null ? { documentId } : {})
      })
    }
    const cumulativeDocumentId =
      typeof bag.cumulativeDocumentId === 'string' && bag.cumulativeDocumentId.length > 0
        ? bag.cumulativeDocumentId
        : undefined
    return {
      success: true,
      data: {
        entries,
        cumulativeScore: bag.cumulativeScore,
        ...(cumulativeDocumentId != null ? { cumulativeDocumentId } : {})
      }
    }
  }
}

export async function readClsProbeState(): Promise<ClsProbeState> {
  const parsed = await readChromeStorageSession(CLS_PROBE_STORAGE_KEY, clsProbeStateSchema)
  return parsed ?? createEmptyClsProbeState()
}

export async function writeClsProbeState(state: ClsProbeState): Promise<void> {
  await writeChromeStorageSession(CLS_PROBE_STORAGE_KEY, state)
}
