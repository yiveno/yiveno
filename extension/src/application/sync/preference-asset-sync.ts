/**
 * 亲写偏好 + 书签附注 asset 通道：对齐四象限 + 日常增量 LWW（ADR-033 批 B/C）。
 * 与摘录同队列串行；瞬时失败不关同步总开关、不回滚摘录。
 * 401 / 403 pro_required 与摘录同口径联动（P1-08）。
 * 写 IDB / push / 水位前须经 isGenerationValid（换号/退出后旧在途结果一律丢弃）。
 * 附注与偏好共用水位 / ack / 代际；偏好阻断时不推进水位、不清阻断态。
 */

import { applyAssetAuthLinkage } from '@/application/sync/asset-auth-linkage'
import { AssetGenerationInvalidatedError } from '@/application/sync/asset-generation-invalidated-error'
import {
  annotationToAssetPayload,
  mergeRemoteBookmarkNotes,
  pushAssetsWithBookmarkNoteChunks,
  type IsolatedAssetPushItem
} from '@/application/sync/bookmark-note-asset-sync'
import {
  isPushDeadLetterBlocking,
  mergePushDeadLetterEntry,
  type PushDeadLetters
} from '@/core/identity/sync-push-dead-letter'
import {
  mergeRemoteNoteEntries,
  noteEntryToAssetPayload,
  synthesizeLegacyProjectionsAfterPull
} from '@/application/sync/note-entry-asset-sync'
import { ensureBookmarkNoteAnnotationBackfill } from '@/application/memory/ensure-bookmark-note-annotation-backfill'
import { ensureNoteEntriesBackfill } from '@/application/memory/note-timeline-service'
import { BookmarkNoteAnnotationSchema } from '@/core/memory/bookmark-note-annotation'
import { NoteEntrySchema } from '@/core/memory/note-entry'
import { mergePreferenceTextParts } from '@/core/preferences/merge-preference-text'
import {
  UserPreferenceRecordSchema,
  isUserPreferenceTombstone,
  type UserPreferenceRecord
} from '@/core/preferences/user-preference'
import { hasAckedBaseSyncPrivacy } from '@/core/identity/privacy-prefs'
import { getOrCreateLocalProfile } from '@/infrastructure/identity/local-profile-service'
import { getPrivacyPrefs } from '@/infrastructure/identity/privacy-prefs-service'
import { getSyncPrefs, patchSyncPrefs } from '@/infrastructure/identity/sync-prefs-service'
import { clampAlignProcessed } from '@/core/identity/sync-align-progress'
import { patchSyncRuntime } from '@/infrastructure/identity/sync-runtime-service'
import {
  pullRemoteSyncAssets,
  type UserPreferenceAssetPayload
} from '@/infrastructure/messaging/memory-sync-api-client'
import { bookmarkNoteAnnotationRepository } from '@/infrastructure/indexeddb/bookmark-note-annotation-repository'
import { noteEntryRepository } from '@/infrastructure/indexeddb/note-entry-repository'
import { userPreferencesRepository } from '@/infrastructure/indexeddb/user-preferences-repository'
import { flowFail, flowOk, flowStart } from '@/infrastructure/logging/flow-log'
import { logger } from '@/infrastructure/logging/logger'

type NoteMergeState = Awaited<ReturnType<typeof mergeRemoteBookmarkNotes>>
type EntryMergeState = Awaited<ReturnType<typeof mergeRemoteNoteEntries>>

/** 取非空 ISO 最大值；全空返回 null（禁止墙钟兜底）。 */
function maxIsoOrNull(...vals: Array<string | null | undefined>): string | null {
  let best: string | null = null
  for (const v of vals) {
    if (v == null) continue
    if (best == null || v > best) best = v
  }
  return best
}

/** 排除仍挡住的 asset 死信（同 updatedAt）。 */
function filterAssetDeadLetters<T extends { updatedAt: string }>(
  items: T[],
  keyOf: (item: T) => string,
  deadLetters: PushDeadLetters | undefined
): T[] {
  if (!deadLetters) {
    return items
  }
  return items.filter(item => !isPushDeadLetterBlocking(deadLetters[keyOf(item)], item.updatedAt))
}

async function persistAssetPushDeadLetters(isolated: IsolatedAssetPushItem[]): Promise<void> {
  if (isolated.length === 0) {
    return
  }
  const prefs = await getSyncPrefs()
  const next: PushDeadLetters = { ...(prefs.assetPushDeadLetters ?? {}) }
  const nowIso = new Date().toISOString()
  for (const item of isolated) {
    next[item.key] = mergePushDeadLetterEntry(next[item.key], {
      reason: item.reason,
      updatedAtAtFailure: item.updatedAt,
      nowIso
    })
  }
  await patchSyncPrefs({ assetPushDeadLetters: next })
  logger.info('MemorySync', 'asset 毒条进死信', {
    count: isolated.length,
    keys: isolated.map(i => i.key).slice(0, 5)
  })
}

/** 推送偏好（可选）+ 待推书签投影 + 时间轴切片。 */
async function pushPreferenceAndPendingNotes(input: {
  accessToken: string
  preference?: UserPreferenceAssetPayload
  noteMerge: NoteMergeState
  entryMerge: EntryMergeState
  isGenerationValid: PreferenceAssetGenerationGuard
}): Promise<void> {
  const prefs = await getSyncPrefs()
  const deadLetters = prefs.assetPushDeadLetters
  const notes = filterAssetDeadLetters(input.noteMerge.toPush, row => row.urlKey, deadLetters).map(
    annotationToAssetPayload
  )
  const entries = filterAssetDeadLetters(input.entryMerge.toPush, row => row.id, deadLetters).map(
    noteEntryToAssetPayload
  )
  input.noteMerge.toPush.length = 0
  input.entryMerge.toPush.length = 0
  const assetTotal = notes.length + entries.length
  try {
    if (assetTotal > 0) {
      // 本阶段原始计数 0/total
      await patchSyncRuntime({
        progressPhase: 'asset',
        progressProcessed: 0,
        progressTotal: assetTotal
      })
    } else {
      // 空段（仅偏好）：只标阶段，不造假分母
      await patchSyncRuntime({ progressPhase: 'asset' }, { clearProgressCounts: true })
    }
  } catch (error) {
    logger.warn('MemorySync', 'asset 进度开段写入失败（不影响推送）', error)
  }
  const pushed = await pushAssetsWithBookmarkNoteChunks({
    accessToken: input.accessToken,
    ...(input.preference ? { preference: input.preference } : {}),
    bookmarkNotes: notes,
    noteEntries: entries,
    isGenerationValid: input.isGenerationValid,
    ...(assetTotal > 0
      ? {
          onBatchProgress: async (progress: { processed: number; total: number }) => {
            if (!(progress.total > 0)) {
              return
            }
            try {
              await patchSyncRuntime({
                progressPhase: 'asset',
                progressProcessed: clampAlignProcessed(progress.processed, progress.total),
                progressTotal: progress.total
              })
            } catch (error) {
              logger.warn('MemorySync', 'asset 分片进度写入失败（不影响推送）', error)
            }
          }
        }
      : {})
  })
  await persistAssetPushDeadLetters(pushed.isolated)
}

/**
 * 水位推进成功后清账号桶全部 backfillPendingPush（annotation + note_entries）。
 * 写失败只 log，不把已成功同步报成失败（下轮全量 pull 幂等重试）。
 */
async function clearBackfillPendingPushMarks(ownerId: string): Promise<void> {
  try {
    const rows = await bookmarkNoteAnnotationRepository.listByOwner(ownerId, {
      includeDeleted: true
    })
    let cleared = 0
    for (const row of rows) {
      if (row.backfillPendingPush !== true) continue
      const { backfillPendingPush: _drop, ...rest } = row
      await bookmarkNoteAnnotationRepository.put(BookmarkNoteAnnotationSchema.parse(rest))
      cleared += 1
    }
    const entryRows = await noteEntryRepository.listByOwner(ownerId, { includeDeleted: true })
    for (const row of entryRows) {
      if (row.backfillPendingPush !== true) continue
      const { backfillPendingPush: _drop, ...rest } = row
      await noteEntryRepository.put(NoteEntrySchema.parse(rest))
      cleared += 1
    }
    if (cleared > 0) {
      logger.info('MemorySync', '已清除回填待推标记', { ownerId, cleared })
    }
  } catch (error) {
    logger.warn('MemorySync', '清除回填待推标记失败（下轮全量 pull 幂等重试）', {
      ownerId,
      error: error instanceof Error ? error.message : String(error)
    })
  }
}

/**
 * 推送剩余附注/时间轴后按本轮观测最大值推进水位（单调不回退）。
 */
async function finalizeAssetRound(input: {
  accessToken: string
  ownerId: string
  noteMerge: NoteMergeState
  entryMerge: EntryMergeState
  preferenceUpdatedAt: string | null
  isGenerationValid: PreferenceAssetGenerationGuard
  flowName: string
  startedAt: number
}): Promise<PreferenceAssetSyncResult | null> {
  if (input.noteMerge.toPush.length > 0 || input.entryMerge.toPush.length > 0) {
    const discarded = await discardIfGenerationInvalid(
      input.isGenerationValid,
      input.flowName,
      input.startedAt
    )
    if (discarded) {
      return discarded
    }
    try {
      await pushPreferenceAndPendingNotes({
        accessToken: input.accessToken,
        noteMerge: input.noteMerge,
        entryMerge: input.entryMerge,
        isGenerationValid: input.isGenerationValid
      })
    } catch (error) {
      return await mapAssetPushCatch(error, input.flowName, input.startedAt)
    }
  }
  const observed = maxIsoOrNull(
    input.preferenceUpdatedAt,
    input.noteMerge.maxUpdatedAt,
    input.entryMerge.maxUpdatedAt
  )
  if (observed == null) {
    // 双空无观测：保持原水位与 blocked，禁止墙钟快进
    return null
  }
  const watermarkResult = await advanceAssetWatermarks(
    observed,
    input.isGenerationValid,
    input.flowName,
    input.startedAt
  )
  // 仅水位推进成功（代际仍有效）后清标记；失败/代际失效/blocked 路径不经此
  if (watermarkResult == null) {
    await clearBackfillPendingPushMarks(input.ownerId)
  }
  return watermarkResult
}

/** 同步入口回填：书签 annotation + 时间轴节点；账号桶 + localProfile。 */
async function ensureAnnotationBackfill(ownerId: string): Promise<{ written: number }> {
  const profile = await getOrCreateLocalProfile()
  const ownerIds =
    profile.localProfileId === ownerId ? [ownerId] : [ownerId, profile.localProfileId]
  const annotation = await ensureBookmarkNoteAnnotationBackfill(ownerIds)
  const timeline = await ensureNoteEntriesBackfill(ownerIds)
  return { written: annotation.written + timeline.written }
}

/** pull 后合并书签投影 + 时间轴，并做旧客户端投影合成。 */
async function mergePulledAssetNotes(input: {
  ownerId: string
  remoteNotes: Parameters<typeof mergeRemoteBookmarkNotes>[0]['remoteNotes']
  remoteEntries: Parameters<typeof mergeRemoteNoteEntries>[0]['remoteEntries']
  localPushSince: string | null
  isGenerationValid: PreferenceAssetGenerationGuard
}): Promise<{ noteMerge: NoteMergeState; entryMerge: EntryMergeState }> {
  const noteMerge = await mergeRemoteBookmarkNotes({
    ownerId: input.ownerId,
    remoteNotes: input.remoteNotes,
    localPushSince: input.localPushSince,
    isGenerationValid: input.isGenerationValid
  })
  const entryMerge = await mergeRemoteNoteEntries({
    ownerId: input.ownerId,
    remoteEntries: input.remoteEntries,
    localPushSince: input.localPushSince,
    isGenerationValid: input.isGenerationValid
  })
  // 过渡期：旧客户端改了单条投影 → 合成新节点（确定性 id）
  await synthesizeLegacyProjectionsAfterPull(input.ownerId)
  return { noteMerge, entryMerge }
}

export type PreferenceAssetSyncResult =
  | { ok: true; skipped?: boolean; reason?: string }
  | {
      ok: false
      errorCode:
        | 'ASSET_PRIVACY_REQUIRED' // 未 ack 当前隐私说明
        | 'ASSET_PULL_FAILED' // pull 失败 / 未知
        | 'ASSET_PUSH_FAILED' // push 失败
        | 'ASSET_MERGE_BLOCKED' // 并集超 20000
        | 'ASSET_APPLY_FAILED' // 本机写失败
        | 'ASSET_GENERATION_INVALIDATED' // 换号/退出后代际失效，丢弃在途写
      error?: string
    }

/** 代际仍有效才允许写 IDB / push / 水位；由 account-sync-handler 绑定既有 generation。 */
export type PreferenceAssetGenerationGuard = () => Promise<boolean>

function capWatermark(iso: string, wallClock: string): string {
  return iso > wallClock ? wallClock : iso
}

function toAssetPayload(row: UserPreferenceRecord): UserPreferenceAssetPayload {
  return {
    id: row.id,
    ownerId: row.ownerId,
    text: isUserPreferenceTombstone(row) ? row.text || null : row.text,
    source: row.source,
    ...(row.sourceLabel ? { sourceLabel: row.sourceLabel } : {}),
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    ...(row.deletedAt != null ? { deletedAt: row.deletedAt } : { deletedAt: null })
  }
}

function fromAssetPayload(remote: UserPreferenceAssetPayload): UserPreferenceRecord {
  const tombstone = remote.deletedAt != null
  return UserPreferenceRecordSchema.parse({
    id: remote.id,
    ownerId: remote.ownerId,
    kind: 'statement',
    text: tombstone ? (remote.text ?? '') : (remote.text ?? ''),
    source: remote.source === 'imported' ? 'imported' : 'manual',
    ...(remote.sourceLabel ? { sourceLabel: remote.sourceLabel } : {}),
    createdAt: remote.createdAt,
    updatedAt: remote.updatedAt,
    ...(tombstone && remote.deletedAt ? { deletedAt: remote.deletedAt } : {})
  })
}

/** asset 入口共用 gate：未 ack → 零 pull 零 push。 */
export async function hasAssetPrivacyAck(): Promise<boolean> {
  const prefs = await getPrivacyPrefs()
  return hasAckedBaseSyncPrivacy(prefs)
}

function generationDiscarded(): PreferenceAssetSyncResult {
  return {
    ok: false,
    errorCode: 'ASSET_GENERATION_INVALIDATED',
    error: 'generation_invalidated'
  }
}

/** 写前复检：失效则诚实返回，不推进水位、不写阻断态。 */
async function discardIfGenerationInvalid(
  isGenerationValid: PreferenceAssetGenerationGuard,
  flowName: string,
  startedAt: number
): Promise<PreferenceAssetSyncResult | null> {
  if (await isGenerationValid()) {
    return null
  }
  logger.info('MemorySync', '偏好 asset 代际/绑定已失效，丢弃在途写', { flow: flowName })
  flowOk('MemorySync', flowName, startedAt, {
    skipped: true,
    reason: 'generation_invalidated'
  })
  return generationDiscarded()
}

/** push / merge 抛代际失效 → 统一映射；其它错误 → ASSET_PUSH_FAILED（含 401/pro_required 联动）。 */
async function mapAssetPushCatch(
  error: unknown,
  flowName: string,
  startedAt: number
): Promise<PreferenceAssetSyncResult> {
  if (error instanceof AssetGenerationInvalidatedError) {
    logger.info('MemorySync', '偏好 asset 代际/绑定已失效，丢弃在途写', { flow: flowName })
    flowOk('MemorySync', flowName, startedAt, {
      skipped: true,
      reason: 'generation_invalidated'
    })
    return generationDiscarded()
  }
  await applyAssetAuthLinkage(error)
  flowFail('MemorySync', flowName, startedAt, error)
  return {
    ok: false,
    errorCode: 'ASSET_PUSH_FAILED',
    ...(error instanceof Error ? { error: error.message } : {})
  }
}

async function advanceAssetWatermarks(
  updatedAt: string,
  isGenerationValid: PreferenceAssetGenerationGuard,
  flowName: string,
  startedAt: number
): Promise<PreferenceAssetSyncResult | null> {
  const discarded = await discardIfGenerationInvalid(isGenerationValid, flowName, startedAt)
  if (discarded) {
    return discarded
  }
  const syncPrefs = await getSyncPrefs()
  // 单调不回退：取已有双水位与本轮观测的 max
  const next = maxIsoOrNull(syncPrefs.assetLastPulledAt, syncPrefs.assetLastPushedAt, updatedAt)
  if (next == null) {
    return null
  }
  const wall = new Date().toISOString()
  const capped = capWatermark(next, wall)
  await patchSyncPrefs({
    assetLastPulledAt: capped,
    assetLastPushedAt: capped,
    assetPreferenceMergeBlocked: false
  })
  return null
}

async function markMergeBlocked(
  isGenerationValid: PreferenceAssetGenerationGuard,
  flowName: string,
  startedAt: number
): Promise<PreferenceAssetSyncResult | null> {
  const discarded = await discardIfGenerationInvalid(isGenerationValid, flowName, startedAt)
  if (discarded) {
    return discarded
  }
  await patchSyncPrefs({ assetPreferenceMergeBlocked: true })
  return null
}

async function applyRemoteToLocal(
  ownerId: string,
  remote: UserPreferenceAssetPayload
): Promise<void> {
  const localAll = await userPreferencesRepository.listByOwner(ownerId, { includeDeleted: true })
  for (const row of localAll) {
    if (row.id !== remote.id) {
      await userPreferencesRepository.hardDeleteById(row.id)
    }
  }
  await userPreferencesRepository.put(fromAssetPayload({ ...remote, ownerId }))
}

export type PreferenceAssetSyncInput = {
  accessToken: string
  ownerId: string
  /** 每次网络 await 之后、任何写之前强制复检 */
  isGenerationValid: PreferenceAssetGenerationGuard
}

/**
 * 首次对齐（四象限）。触发：SET_SYNC_ENABLED 摘录对齐之后；或增量时 asset 水位皆空。
 */
export async function alignPreferenceAssets(
  input: PreferenceAssetSyncInput
): Promise<PreferenceAssetSyncResult> {
  const startedAt = flowStart('MemorySync', 'alignPreferenceAssets', { ownerId: input.ownerId })
  const flowName = 'alignPreferenceAssets'
  try {
    if (!(await hasAssetPrivacyAck())) {
      flowOk('MemorySync', flowName, startedAt, {
        skipped: true,
        reason: 'privacy_not_acked'
      })
      return { ok: true, skipped: true, reason: 'privacy_not_acked' }
    }

    let pulled: Awaited<ReturnType<typeof pullRemoteSyncAssets>>
    try {
      pulled = await pullRemoteSyncAssets(input.accessToken)
    } catch (error) {
      await applyAssetAuthLinkage(error)
      flowFail('MemorySync', flowName, startedAt, error)
      return {
        ok: false,
        errorCode: 'ASSET_PULL_FAILED',
        ...(error instanceof Error ? { error: error.message } : {})
      }
    }

    {
      const discarded = await discardIfGenerationInvalid(
        input.isGenerationValid,
        flowName,
        startedAt
      )
      if (discarded) {
        return discarded
      }
    }

    await ensureAnnotationBackfill(input.ownerId)
    const { noteMerge, entryMerge } = await mergePulledAssetNotes({
      ownerId: input.ownerId,
      remoteNotes: pulled.bookmarkNotes,
      remoteEntries: pulled.noteEntries,
      localPushSince: null,
      isGenerationValid: input.isGenerationValid
    })

    const local = await userPreferencesRepository.getForSync(input.ownerId)
    const remote = pulled.preference
    const localAlive = local != null && !isUserPreferenceTombstone(local)
    const localTomb = local != null && isUserPreferenceTombstone(local)
    const remoteAlive = remote != null && remote.deletedAt == null
    const remoteTomb = remote != null && remote.deletedAt != null
    const hasLocal = local != null
    const hasRemote = remote != null

    const wall = new Date().toISOString()

    // 无 × 无 → 仅按本轮附注观测推进；无观测不墙钟快进
    if (!hasLocal && !hasRemote) {
      const finalize = await finalizeAssetRound({
        accessToken: input.accessToken,
        ownerId: input.ownerId,
        noteMerge,
        entryMerge,
        preferenceUpdatedAt: null,
        isGenerationValid: input.isGenerationValid,
        flowName,
        startedAt
      })
      if (finalize) {
        return finalize
      }
      flowOk('MemorySync', flowName, startedAt, { quadrant: 'empty_empty' })
      return { ok: true }
    }

    // 有 × 无 → push 本机偏好（含墓碑）+ 附注
    if (hasLocal && !hasRemote) {
      {
        const discarded = await discardIfGenerationInvalid(
          input.isGenerationValid,
          flowName,
          startedAt
        )
        if (discarded) {
          return discarded
        }
      }
      try {
        await pushPreferenceAndPendingNotes({
          accessToken: input.accessToken,
          preference: toAssetPayload(local!),
          noteMerge,
          entryMerge,
          isGenerationValid: input.isGenerationValid
        })
      } catch (error) {
        return await mapAssetPushCatch(error, flowName, startedAt)
      }
      const watermarkDiscard = await finalizeAssetRound({
        accessToken: input.accessToken,
        ownerId: input.ownerId,
        noteMerge,
        entryMerge,
        preferenceUpdatedAt: local!.updatedAt,
        isGenerationValid: input.isGenerationValid,
        flowName,
        startedAt
      })
      if (watermarkDiscard) {
        return watermarkDiscard
      }
      flowOk('MemorySync', flowName, startedAt, { quadrant: 'local_only' })
      return { ok: true }
    }

    // 无 × 有 → pull 写本机
    if (!hasLocal && hasRemote) {
      {
        const discarded = await discardIfGenerationInvalid(
          input.isGenerationValid,
          flowName,
          startedAt
        )
        if (discarded) {
          return discarded
        }
      }
      try {
        await applyRemoteToLocal(input.ownerId, remote!)
      } catch (error) {
        flowFail('MemorySync', flowName, startedAt, error)
        return {
          ok: false,
          errorCode: 'ASSET_APPLY_FAILED',
          ...(error instanceof Error ? { error: error.message } : {})
        }
      }
      const watermarkDiscard = await finalizeAssetRound({
        accessToken: input.accessToken,
        ownerId: input.ownerId,
        noteMerge,
        entryMerge,
        preferenceUpdatedAt: remote!.updatedAt,
        isGenerationValid: input.isGenerationValid,
        flowName,
        startedAt
      })
      if (watermarkDiscard) {
        return watermarkDiscard
      }
      flowOk('MemorySync', flowName, startedAt, { quadrant: 'remote_only' })
      return { ok: true }
    }

    // 有 × 有
    const bothAlive = localAlive && remoteAlive
    const bothTomb = localTomb && remoteTomb

    if (bothAlive) {
      const localText = local!.text.trim()
      const remoteText = (remote!.text ?? '').trim()
      if (localText === remoteText) {
        // 同文：严格大于才 local 胜；相等 → remote 胜；同文且相等可直接推进水位免无意义 push
        const localNewer = local!.updatedAt > remote!.updatedAt
        if (local!.updatedAt === remote!.updatedAt) {
          const watermarkDiscard = await finalizeAssetRound({
            accessToken: input.accessToken,
            ownerId: input.ownerId,
            noteMerge,
            entryMerge,
            preferenceUpdatedAt: remote!.updatedAt,
            isGenerationValid: input.isGenerationValid,
            flowName,
            startedAt
          })
          if (watermarkDiscard) {
            return watermarkDiscard
          }
          flowOk('MemorySync', flowName, startedAt, { quadrant: 'same_text_equal' })
          return { ok: true }
        }
        if (!localNewer) {
          {
            const discarded = await discardIfGenerationInvalid(
              input.isGenerationValid,
              flowName,
              startedAt
            )
            if (discarded) {
              return discarded
            }
          }
          await applyRemoteToLocal(input.ownerId, remote!)
        } else {
          {
            const discarded = await discardIfGenerationInvalid(
              input.isGenerationValid,
              flowName,
              startedAt
            )
            if (discarded) {
              return discarded
            }
          }
          try {
            await pushPreferenceAndPendingNotes({
              accessToken: input.accessToken,
              preference: toAssetPayload(local!),
              noteMerge,
              entryMerge,
              isGenerationValid: input.isGenerationValid
            })
          } catch (error) {
            return await mapAssetPushCatch(error, flowName, startedAt)
          }
        }
        const winnerUpdatedAt = localNewer ? local!.updatedAt : remote!.updatedAt
        const watermarkDiscard = await finalizeAssetRound({
          accessToken: input.accessToken,
          ownerId: input.ownerId,
          noteMerge,
          entryMerge,
          preferenceUpdatedAt: winnerUpdatedAt,
          isGenerationValid: input.isGenerationValid,
          flowName,
          startedAt
        })
        if (watermarkDiscard) {
          return watermarkDiscard
        }
        flowOk('MemorySync', flowName, startedAt, { quadrant: 'same_text' })
        return { ok: true }
      }

      // 异文并集合并：先 push 成功再落盘本机（避免 push 失败已改本机 updatedAt）
      let mergedText: string
      try {
        mergedText = mergePreferenceTextParts([local!.text, remote!.text ?? ''])
      } catch {
        const blockDiscard = await markMergeBlocked(input.isGenerationValid, flowName, startedAt)
        if (blockDiscard) {
          return blockDiscard
        }
        logger.warn('MemorySync', '偏好对齐并集超限，阻断 asset 水位', {
          ownerId: input.ownerId
        })
        flowOk('MemorySync', flowName, startedAt, {
          ok: false,
          errorCode: 'ASSET_MERGE_BLOCKED'
        })
        return { ok: false, errorCode: 'ASSET_MERGE_BLOCKED' }
      }

      const merged: UserPreferenceRecord = UserPreferenceRecordSchema.parse({
        id: local!.id,
        ownerId: input.ownerId,
        kind: 'statement',
        text: mergedText,
        source:
          remote!.source === 'imported' || local!.source === 'imported' ? 'imported' : 'manual',
        ...(local!.sourceLabel || remote!.sourceLabel
          ? { sourceLabel: local!.sourceLabel ?? remote!.sourceLabel }
          : {}),
        createdAt: local!.createdAt <= remote!.createdAt ? local!.createdAt : remote!.createdAt,
        updatedAt: wall
      })
      {
        const discarded = await discardIfGenerationInvalid(
          input.isGenerationValid,
          flowName,
          startedAt
        )
        if (discarded) {
          return discarded
        }
      }
      try {
        await pushPreferenceAndPendingNotes({
          accessToken: input.accessToken,
          preference: toAssetPayload(merged),
          noteMerge,
          entryMerge,
          isGenerationValid: input.isGenerationValid
        })
      } catch (error) {
        return await mapAssetPushCatch(error, flowName, startedAt)
      }
      {
        const discarded = await discardIfGenerationInvalid(
          input.isGenerationValid,
          flowName,
          startedAt
        )
        if (discarded) {
          return discarded
        }
      }
      await userPreferencesRepository.put(merged)
      const leftovers = await userPreferencesRepository.listByOwner(input.ownerId, {
        includeDeleted: true
      })
      for (const row of leftovers) {
        if (row.id !== merged.id) {
          await userPreferencesRepository.hardDeleteById(row.id)
        }
      }
      const watermarkDiscard = await finalizeAssetRound({
        accessToken: input.accessToken,
        ownerId: input.ownerId,
        noteMerge,
        entryMerge,
        preferenceUpdatedAt: merged.updatedAt,
        isGenerationValid: input.isGenerationValid,
        flowName,
        startedAt
      })
      if (watermarkDiscard) {
        return watermarkDiscard
      }
      flowOk('MemorySync', flowName, startedAt, { quadrant: 'merge' })
      return { ok: true }
    }

    // 一侧墓碑一侧存活 → LWW；双墓碑亦 LWW；相等 → remote 胜（严格大于）
    if ((localTomb && remoteAlive) || (localAlive && remoteTomb) || bothTomb) {
      const localNewer = local!.updatedAt > remote!.updatedAt
      if (localNewer) {
        {
          const discarded = await discardIfGenerationInvalid(
            input.isGenerationValid,
            flowName,
            startedAt
          )
          if (discarded) {
            return discarded
          }
        }
        try {
          await pushPreferenceAndPendingNotes({
            accessToken: input.accessToken,
            preference: toAssetPayload(local!),
            noteMerge,
            entryMerge,
            isGenerationValid: input.isGenerationValid
          })
        } catch (error) {
          return await mapAssetPushCatch(error, flowName, startedAt)
        }
        const watermarkDiscard = await finalizeAssetRound({
          accessToken: input.accessToken,
          ownerId: input.ownerId,
          noteMerge,
          entryMerge,
          preferenceUpdatedAt: local!.updatedAt,
          isGenerationValid: input.isGenerationValid,
          flowName,
          startedAt
        })
        if (watermarkDiscard) {
          return watermarkDiscard
        }
      } else {
        {
          const discarded = await discardIfGenerationInvalid(
            input.isGenerationValid,
            flowName,
            startedAt
          )
          if (discarded) {
            return discarded
          }
        }
        try {
          await applyRemoteToLocal(input.ownerId, remote!)
        } catch (error) {
          flowFail('MemorySync', flowName, startedAt, error)
          return {
            ok: false,
            errorCode: 'ASSET_APPLY_FAILED',
            ...(error instanceof Error ? { error: error.message } : {})
          }
        }
        const watermarkDiscard = await finalizeAssetRound({
          accessToken: input.accessToken,
          ownerId: input.ownerId,
          noteMerge,
          entryMerge,
          preferenceUpdatedAt: remote!.updatedAt,
          isGenerationValid: input.isGenerationValid,
          flowName,
          startedAt
        })
        if (watermarkDiscard) {
          return watermarkDiscard
        }
      }
      flowOk('MemorySync', flowName, startedAt, { quadrant: 'tombstone_lww' })
      return { ok: true }
    }

    {
      const finalize = await finalizeAssetRound({
        accessToken: input.accessToken,
        ownerId: input.ownerId,
        noteMerge,
        entryMerge,
        preferenceUpdatedAt: null,
        isGenerationValid: input.isGenerationValid,
        flowName,
        startedAt
      })
      if (finalize) {
        return finalize
      }
    }
    flowOk('MemorySync', flowName, startedAt, { quadrant: 'noop' })
    return { ok: true }
  } catch (error) {
    if (error instanceof AssetGenerationInvalidatedError) {
      return await mapAssetPushCatch(error, flowName, startedAt)
    }
    flowFail('MemorySync', flowName, startedAt, error)
    return {
      ok: false,
      errorCode: 'ASSET_APPLY_FAILED',
      ...(error instanceof Error ? { error: error.message } : {})
    }
  }
}

/**
 * 日常增量 LWW（偏好单例全量比对；附注按 asset 水位 since 增量）。
 * asset 水位皆空 → 改走首次对齐。
 */
export async function runIncrementalPreferenceAssetSync(
  input: PreferenceAssetSyncInput
): Promise<PreferenceAssetSyncResult> {
  const startedAt = flowStart('MemorySync', 'incrementalPreferenceAssets', {
    ownerId: input.ownerId
  })
  const flowName = 'incrementalPreferenceAssets'
  try {
    if (!(await hasAssetPrivacyAck())) {
      flowOk('MemorySync', flowName, startedAt, {
        skipped: true,
        reason: 'privacy_not_acked'
      })
      return { ok: true, skipped: true, reason: 'privacy_not_acked' }
    }

    const syncPrefs = await getSyncPrefs()
    if (syncPrefs.assetLastPulledAt == null && syncPrefs.assetLastPushedAt == null) {
      return alignPreferenceAssets(input)
    }
    // 偏好并集超限阻断态：走首对齐（异文超限分支不 finalize、保持 blocked）
    if (syncPrefs.assetPreferenceMergeBlocked === true) {
      return alignPreferenceAssets(input)
    }

    // 先回填再决策 pull：账号桶标记行须全量 pull + 完整 LWW，禁止增量 since 漏掉云端较新行后盲 upsert
    await ensureAnnotationBackfill(input.ownerId)
    const hasPendingBackfillPush =
      (await bookmarkNoteAnnotationRepository.hasBackfillPendingPush(input.ownerId)) ||
      (await noteEntryRepository.hasBackfillPendingPush(input.ownerId))

    let pulled: Awaited<ReturnType<typeof pullRemoteSyncAssets>>
    try {
      if (hasPendingBackfillPush) {
        pulled = await pullRemoteSyncAssets(input.accessToken)
      } else {
        const since = syncPrefs.assetLastPulledAt ?? undefined
        pulled = await pullRemoteSyncAssets(input.accessToken, {
          ...(since ? { since } : {})
        })
      }
    } catch (error) {
      await applyAssetAuthLinkage(error)
      flowFail('MemorySync', flowName, startedAt, error)
      return {
        ok: false,
        errorCode: 'ASSET_PULL_FAILED',
        ...(error instanceof Error ? { error: error.message } : {})
      }
    }

    {
      const discarded = await discardIfGenerationInvalid(
        input.isGenerationValid,
        flowName,
        startedAt
      )
      if (discarded) {
        return discarded
      }
    }

    const { noteMerge, entryMerge } = await mergePulledAssetNotes({
      ownerId: input.ownerId,
      remoteNotes: pulled.bookmarkNotes,
      remoteEntries: pulled.noteEntries,
      localPushSince: hasPendingBackfillPush ? null : (syncPrefs.assetLastPushedAt ?? null),
      isGenerationValid: input.isGenerationValid
    })

    const local = await userPreferencesRepository.getForSync(input.ownerId)
    const remote = pulled.preference

    if (local == null && remote == null) {
      const finalize = await finalizeAssetRound({
        accessToken: input.accessToken,
        ownerId: input.ownerId,
        noteMerge,
        entryMerge,
        preferenceUpdatedAt: null,
        isGenerationValid: input.isGenerationValid,
        flowName,
        startedAt
      })
      if (finalize) {
        return finalize
      }
      flowOk('MemorySync', flowName, startedAt, { bothEmpty: true })
      return { ok: true }
    }

    if (local == null && remote != null) {
      {
        const discarded = await discardIfGenerationInvalid(
          input.isGenerationValid,
          flowName,
          startedAt
        )
        if (discarded) {
          return discarded
        }
      }
      await applyRemoteToLocal(input.ownerId, remote)
      const watermarkDiscard = await finalizeAssetRound({
        accessToken: input.accessToken,
        ownerId: input.ownerId,
        noteMerge,
        entryMerge,
        preferenceUpdatedAt: remote.updatedAt,
        isGenerationValid: input.isGenerationValid,
        flowName,
        startedAt
      })
      if (watermarkDiscard) {
        return watermarkDiscard
      }
      flowOk('MemorySync', flowName, startedAt, { applied: 'remote' })
      return { ok: true }
    }

    if (local != null && remote == null) {
      {
        const discarded = await discardIfGenerationInvalid(
          input.isGenerationValid,
          flowName,
          startedAt
        )
        if (discarded) {
          return discarded
        }
      }
      try {
        await pushPreferenceAndPendingNotes({
          accessToken: input.accessToken,
          preference: toAssetPayload(local),
          noteMerge,
          entryMerge,
          isGenerationValid: input.isGenerationValid
        })
      } catch (error) {
        return await mapAssetPushCatch(error, flowName, startedAt)
      }
      const watermarkDiscard = await finalizeAssetRound({
        accessToken: input.accessToken,
        ownerId: input.ownerId,
        noteMerge,
        entryMerge,
        preferenceUpdatedAt: local.updatedAt,
        isGenerationValid: input.isGenerationValid,
        flowName,
        startedAt
      })
      if (watermarkDiscard) {
        return watermarkDiscard
      }
      flowOk('MemorySync', flowName, startedAt, { pushed: 'local' })
      return { ok: true }
    }

    // 相等（含 updatedAt）→ remote 胜（与摘录 merge 纪律一致）
    const localNewer = local!.updatedAt > remote!.updatedAt
    const remoteNewerOrEqual = remote!.updatedAt >= local!.updatedAt

    if (localNewer) {
      {
        const discarded = await discardIfGenerationInvalid(
          input.isGenerationValid,
          flowName,
          startedAt
        )
        if (discarded) {
          return discarded
        }
      }
      try {
        await pushPreferenceAndPendingNotes({
          accessToken: input.accessToken,
          preference: toAssetPayload(local!),
          noteMerge,
          entryMerge,
          isGenerationValid: input.isGenerationValid
        })
      } catch (error) {
        return await mapAssetPushCatch(error, flowName, startedAt)
      }
      const watermarkDiscard = await finalizeAssetRound({
        accessToken: input.accessToken,
        ownerId: input.ownerId,
        noteMerge,
        entryMerge,
        preferenceUpdatedAt: local!.updatedAt,
        isGenerationValid: input.isGenerationValid,
        flowName,
        startedAt
      })
      if (watermarkDiscard) {
        return watermarkDiscard
      }
      flowOk('MemorySync', flowName, startedAt, { winner: 'local' })
      return { ok: true }
    }

    if (remoteNewerOrEqual) {
      {
        const discarded = await discardIfGenerationInvalid(
          input.isGenerationValid,
          flowName,
          startedAt
        )
        if (discarded) {
          return discarded
        }
      }
      await applyRemoteToLocal(input.ownerId, remote!)
      const watermarkDiscard = await finalizeAssetRound({
        accessToken: input.accessToken,
        ownerId: input.ownerId,
        noteMerge,
        entryMerge,
        preferenceUpdatedAt: remote!.updatedAt,
        isGenerationValid: input.isGenerationValid,
        flowName,
        startedAt
      })
      if (watermarkDiscard) {
        return watermarkDiscard
      }
      flowOk('MemorySync', flowName, startedAt, { winner: 'remote' })
      return { ok: true }
    }

    {
      const finalize = await finalizeAssetRound({
        accessToken: input.accessToken,
        ownerId: input.ownerId,
        noteMerge,
        entryMerge,
        preferenceUpdatedAt: null,
        isGenerationValid: input.isGenerationValid,
        flowName,
        startedAt
      })
      if (finalize) {
        return finalize
      }
    }
    flowOk('MemorySync', flowName, startedAt, { noop: true })
    return { ok: true }
  } catch (error) {
    if (error instanceof AssetGenerationInvalidatedError) {
      return await mapAssetPushCatch(error, flowName, startedAt)
    }
    flowFail('MemorySync', flowName, startedAt, error)
    return {
      ok: false,
      errorCode: 'ASSET_APPLY_FAILED',
      ...(error instanceof Error ? { error: error.message } : {})
    }
  }
}
