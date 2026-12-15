/**
 * 亲写偏好 asset 通道：对齐四象限 + 日常增量 LWW（ADR-033 批 B）。
 * 与摘录同队列串行；失败不关同步总开关、不回滚摘录；本批 push 只带 preference。
 */

import { mergePreferenceTextParts } from '@/core/preferences/merge-preference-text'
import {
  UserPreferenceRecordSchema,
  isUserPreferenceTombstone,
  type UserPreferenceRecord
} from '@/core/preferences/user-preference'
import { hasAckedCurrentPrivacyNotice } from '@/core/identity/privacy-prefs'
import { getPrivacyPrefs } from '@/infrastructure/identity/privacy-prefs-service'
import { getSyncPrefs, patchSyncPrefs } from '@/infrastructure/identity/sync-prefs-service'
import {
  pullRemoteSyncAssets,
  pushRemoteSyncAssets,
  type UserPreferenceAssetPayload
} from '@/infrastructure/messaging/memory-sync-api-client'
import { userPreferencesRepository } from '@/infrastructure/indexeddb/user-preferences-repository'
import { flowFail, flowOk, flowStart } from '@/infrastructure/logging/flow-log'
import { logger } from '@/infrastructure/logging/logger'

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
      error?: string
    }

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
  return hasAckedCurrentPrivacyNotice(prefs)
}

async function advanceAssetWatermarks(updatedAt: string): Promise<void> {
  const wall = new Date().toISOString()
  const capped = capWatermark(updatedAt, wall)
  await patchSyncPrefs({
    assetLastPulledAt: capped,
    assetLastPushedAt: capped,
    assetPreferenceMergeBlocked: false
  })
}

async function markMergeBlocked(): Promise<void> {
  await patchSyncPrefs({ assetPreferenceMergeBlocked: true })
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

/**
 * 首次对齐（四象限）。触发：SET_SYNC_ENABLED 摘录对齐之后；或增量时 asset 水位皆空。
 */
export async function alignPreferenceAssets(input: {
  accessToken: string
  ownerId: string
}): Promise<PreferenceAssetSyncResult> {
  const startedAt = flowStart('MemorySync', 'alignPreferenceAssets', { ownerId: input.ownerId })
  try {
    if (!(await hasAssetPrivacyAck())) {
      flowOk('MemorySync', 'alignPreferenceAssets', startedAt, {
        skipped: true,
        reason: 'privacy_not_acked'
      })
      return { ok: true, skipped: true, reason: 'privacy_not_acked' }
    }

    let pulled: Awaited<ReturnType<typeof pullRemoteSyncAssets>>
    try {
      pulled = await pullRemoteSyncAssets(input.accessToken)
    } catch (error) {
      flowFail('MemorySync', 'alignPreferenceAssets', startedAt, error)
      return {
        ok: false,
        errorCode: 'ASSET_PULL_FAILED',
        ...(error instanceof Error ? { error: error.message } : {})
      }
    }

    const local = await userPreferencesRepository.getForSync(input.ownerId)
    const remote = pulled.preference
    const localAlive = local != null && !isUserPreferenceTombstone(local)
    const localTomb = local != null && isUserPreferenceTombstone(local)
    const remoteAlive = remote != null && remote.deletedAt == null
    const remoteTomb = remote != null && remote.deletedAt != null
    const hasLocal = local != null
    const hasRemote = remote != null

    const wall = new Date().toISOString()

    // 无 × 无 → 只置水位基线
    if (!hasLocal && !hasRemote) {
      await patchSyncPrefs({
        assetLastPulledAt: wall,
        assetLastPushedAt: wall,
        assetPreferenceMergeBlocked: false
      })
      flowOk('MemorySync', 'alignPreferenceAssets', startedAt, { quadrant: 'empty_empty' })
      return { ok: true }
    }

    // 有 × 无 → push 本机（含墓碑）
    if (hasLocal && !hasRemote) {
      try {
        await pushRemoteSyncAssets(input.accessToken, {
          preference: toAssetPayload(local!)
        })
      } catch (error) {
        flowFail('MemorySync', 'alignPreferenceAssets', startedAt, error)
        return {
          ok: false,
          errorCode: 'ASSET_PUSH_FAILED',
          ...(error instanceof Error ? { error: error.message } : {})
        }
      }
      await advanceAssetWatermarks(local!.updatedAt)
      flowOk('MemorySync', 'alignPreferenceAssets', startedAt, { quadrant: 'local_only' })
      return { ok: true }
    }

    // 无 × 有 → pull 写本机
    if (!hasLocal && hasRemote) {
      try {
        await applyRemoteToLocal(input.ownerId, remote!)
      } catch (error) {
        flowFail('MemorySync', 'alignPreferenceAssets', startedAt, error)
        return {
          ok: false,
          errorCode: 'ASSET_APPLY_FAILED',
          ...(error instanceof Error ? { error: error.message } : {})
        }
      }
      await advanceAssetWatermarks(remote!.updatedAt)
      flowOk('MemorySync', 'alignPreferenceAssets', startedAt, { quadrant: 'remote_only' })
      return { ok: true }
    }

    // 有 × 有
    const bothAlive = localAlive && remoteAlive
    const bothTomb = localTomb && remoteTomb

    if (bothAlive) {
      const localText = local!.text.trim()
      const remoteText = (remote!.text ?? '').trim()
      if (localText === remoteText) {
        // 同文：取较新 updatedAt 收敛
        const localNewer = local!.updatedAt >= remote!.updatedAt
        const winner = localNewer ? local! : fromAssetPayload(remote!)
        if (!localNewer) {
          await applyRemoteToLocal(input.ownerId, remote!)
        } else {
          try {
            await pushRemoteSyncAssets(input.accessToken, {
              preference: toAssetPayload(local!)
            })
          } catch (error) {
            flowFail('MemorySync', 'alignPreferenceAssets', startedAt, error)
            return {
              ok: false,
              errorCode: 'ASSET_PUSH_FAILED',
              ...(error instanceof Error ? { error: error.message } : {})
            }
          }
        }
        await advanceAssetWatermarks(winner.updatedAt)
        flowOk('MemorySync', 'alignPreferenceAssets', startedAt, { quadrant: 'same_text' })
        return { ok: true }
      }

      // 异文并集合并
      let mergedText: string
      try {
        mergedText = mergePreferenceTextParts([local!.text, remote!.text ?? ''])
      } catch {
        await markMergeBlocked()
        logger.warn('MemorySync', '偏好对齐并集超限，阻断 asset 水位', {
          ownerId: input.ownerId
        })
        flowOk('MemorySync', 'alignPreferenceAssets', startedAt, {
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
      await userPreferencesRepository.put(merged)
      // 清其它本地行
      const leftovers = await userPreferencesRepository.listByOwner(input.ownerId, {
        includeDeleted: true
      })
      for (const row of leftovers) {
        if (row.id !== merged.id) {
          await userPreferencesRepository.hardDeleteById(row.id)
        }
      }
      try {
        await pushRemoteSyncAssets(input.accessToken, {
          preference: toAssetPayload(merged)
        })
      } catch (error) {
        flowFail('MemorySync', 'alignPreferenceAssets', startedAt, error)
        return {
          ok: false,
          errorCode: 'ASSET_PUSH_FAILED',
          ...(error instanceof Error ? { error: error.message } : {})
        }
      }
      await advanceAssetWatermarks(merged.updatedAt)
      flowOk('MemorySync', 'alignPreferenceAssets', startedAt, { quadrant: 'merge' })
      return { ok: true }
    }

    // 一侧墓碑一侧存活 → LWW；双墓碑亦 LWW
    if ((localTomb && remoteAlive) || (localAlive && remoteTomb) || bothTomb) {
      const localNewer = local!.updatedAt >= remote!.updatedAt
      if (localNewer) {
        try {
          await pushRemoteSyncAssets(input.accessToken, {
            preference: toAssetPayload(local!)
          })
        } catch (error) {
          flowFail('MemorySync', 'alignPreferenceAssets', startedAt, error)
          return {
            ok: false,
            errorCode: 'ASSET_PUSH_FAILED',
            ...(error instanceof Error ? { error: error.message } : {})
          }
        }
        await advanceAssetWatermarks(local!.updatedAt)
      } else {
        try {
          await applyRemoteToLocal(input.ownerId, remote!)
        } catch (error) {
          flowFail('MemorySync', 'alignPreferenceAssets', startedAt, error)
          return {
            ok: false,
            errorCode: 'ASSET_APPLY_FAILED',
            ...(error instanceof Error ? { error: error.message } : {})
          }
        }
        await advanceAssetWatermarks(remote!.updatedAt)
      }
      flowOk('MemorySync', 'alignPreferenceAssets', startedAt, { quadrant: 'tombstone_lww' })
      return { ok: true }
    }

    flowOk('MemorySync', 'alignPreferenceAssets', startedAt, { quadrant: 'noop' })
    return { ok: true }
  } catch (error) {
    flowFail('MemorySync', 'alignPreferenceAssets', startedAt, error)
    return {
      ok: false,
      errorCode: 'ASSET_APPLY_FAILED',
      ...(error instanceof Error ? { error: error.message } : {})
    }
  }
}

/**
 * 日常增量 LWW（偏好单例全量比对，不依赖 since）。
 * asset 水位皆空 → 改走首次对齐。
 */
export async function runIncrementalPreferenceAssetSync(input: {
  accessToken: string
  ownerId: string
}): Promise<PreferenceAssetSyncResult> {
  const startedAt = flowStart('MemorySync', 'incrementalPreferenceAssets', {
    ownerId: input.ownerId
  })
  try {
    if (!(await hasAssetPrivacyAck())) {
      flowOk('MemorySync', 'incrementalPreferenceAssets', startedAt, {
        skipped: true,
        reason: 'privacy_not_acked'
      })
      return { ok: true, skipped: true, reason: 'privacy_not_acked' }
    }

    const syncPrefs = await getSyncPrefs()
    if (syncPrefs.assetLastPulledAt == null && syncPrefs.assetLastPushedAt == null) {
      return alignPreferenceAssets(input)
    }

    let pulled: Awaited<ReturnType<typeof pullRemoteSyncAssets>>
    try {
      pulled = await pullRemoteSyncAssets(input.accessToken)
    } catch (error) {
      flowFail('MemorySync', 'incrementalPreferenceAssets', startedAt, error)
      return {
        ok: false,
        errorCode: 'ASSET_PULL_FAILED',
        ...(error instanceof Error ? { error: error.message } : {})
      }
    }

    const local = await userPreferencesRepository.getForSync(input.ownerId)
    const remote = pulled.preference

    if (local == null && remote == null) {
      const wall = new Date().toISOString()
      await patchSyncPrefs({
        assetLastPulledAt: wall,
        assetLastPushedAt: wall,
        assetPreferenceMergeBlocked: false
      })
      flowOk('MemorySync', 'incrementalPreferenceAssets', startedAt, { bothEmpty: true })
      return { ok: true }
    }

    if (local == null && remote != null) {
      await applyRemoteToLocal(input.ownerId, remote)
      await advanceAssetWatermarks(remote.updatedAt)
      flowOk('MemorySync', 'incrementalPreferenceAssets', startedAt, { applied: 'remote' })
      return { ok: true }
    }

    if (local != null && remote == null) {
      try {
        await pushRemoteSyncAssets(input.accessToken, {
          preference: toAssetPayload(local)
        })
      } catch (error) {
        flowFail('MemorySync', 'incrementalPreferenceAssets', startedAt, error)
        return {
          ok: false,
          errorCode: 'ASSET_PUSH_FAILED',
          ...(error instanceof Error ? { error: error.message } : {})
        }
      }
      await advanceAssetWatermarks(local.updatedAt)
      flowOk('MemorySync', 'incrementalPreferenceAssets', startedAt, { pushed: 'local' })
      return { ok: true }
    }

    // 相等（含 updatedAt）→ remote 胜（与摘录 merge 纪律一致）
    const localNewer = local!.updatedAt > remote!.updatedAt
    const remoteNewerOrEqual = remote!.updatedAt >= local!.updatedAt

    if (localNewer) {
      try {
        await pushRemoteSyncAssets(input.accessToken, {
          preference: toAssetPayload(local!)
        })
      } catch (error) {
        flowFail('MemorySync', 'incrementalPreferenceAssets', startedAt, error)
        return {
          ok: false,
          errorCode: 'ASSET_PUSH_FAILED',
          ...(error instanceof Error ? { error: error.message } : {})
        }
      }
      await advanceAssetWatermarks(local!.updatedAt)
      flowOk('MemorySync', 'incrementalPreferenceAssets', startedAt, { winner: 'local' })
      return { ok: true }
    }

    if (remoteNewerOrEqual) {
      await applyRemoteToLocal(input.ownerId, remote!)
      await advanceAssetWatermarks(remote!.updatedAt)
      flowOk('MemorySync', 'incrementalPreferenceAssets', startedAt, { winner: 'remote' })
      return { ok: true }
    }

    flowOk('MemorySync', 'incrementalPreferenceAssets', startedAt, { noop: true })
    return { ok: true }
  } catch (error) {
    flowFail('MemorySync', 'incrementalPreferenceAssets', startedAt, error)
    return {
      ok: false,
      errorCode: 'ASSET_APPLY_FAILED',
      ...(error instanceof Error ? { error: error.message } : {})
    }
  }
}
