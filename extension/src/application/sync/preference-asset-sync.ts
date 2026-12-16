/**
 * 亲写偏好 asset 通道：对齐四象限 + 日常增量 LWW（ADR-033 批 B）。
 * 与摘录同队列串行；失败不关同步总开关、不回滚摘录；本批 push 只带 preference。
 * 写 IDB / push / 水位前须经 isGenerationValid（换号/退出后旧在途结果一律丢弃）。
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
  return hasAckedCurrentPrivacyNotice(prefs)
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
  const wall = new Date().toISOString()
  const capped = capWatermark(updatedAt, wall)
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
      const discarded = await discardIfGenerationInvalid(
        input.isGenerationValid,
        flowName,
        startedAt
      )
      if (discarded) {
        return discarded
      }
      await patchSyncPrefs({
        assetLastPulledAt: wall,
        assetLastPushedAt: wall,
        assetPreferenceMergeBlocked: false
      })
      flowOk('MemorySync', flowName, startedAt, { quadrant: 'empty_empty' })
      return { ok: true }
    }

    // 有 × 无 → push 本机（含墓碑）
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
        await pushRemoteSyncAssets(input.accessToken, {
          preference: toAssetPayload(local!)
        })
      } catch (error) {
        flowFail('MemorySync', flowName, startedAt, error)
        return {
          ok: false,
          errorCode: 'ASSET_PUSH_FAILED',
          ...(error instanceof Error ? { error: error.message } : {})
        }
      }
      const watermarkDiscard = await advanceAssetWatermarks(
        local!.updatedAt,
        input.isGenerationValid,
        flowName,
        startedAt
      )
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
      const watermarkDiscard = await advanceAssetWatermarks(
        remote!.updatedAt,
        input.isGenerationValid,
        flowName,
        startedAt
      )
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
          const watermarkDiscard = await advanceAssetWatermarks(
            remote!.updatedAt,
            input.isGenerationValid,
            flowName,
            startedAt
          )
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
            await pushRemoteSyncAssets(input.accessToken, {
              preference: toAssetPayload(local!)
            })
          } catch (error) {
            flowFail('MemorySync', flowName, startedAt, error)
            return {
              ok: false,
              errorCode: 'ASSET_PUSH_FAILED',
              ...(error instanceof Error ? { error: error.message } : {})
            }
          }
        }
        const winnerUpdatedAt = localNewer ? local!.updatedAt : remote!.updatedAt
        const watermarkDiscard = await advanceAssetWatermarks(
          winnerUpdatedAt,
          input.isGenerationValid,
          flowName,
          startedAt
        )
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
        await pushRemoteSyncAssets(input.accessToken, {
          preference: toAssetPayload(merged)
        })
      } catch (error) {
        flowFail('MemorySync', flowName, startedAt, error)
        return {
          ok: false,
          errorCode: 'ASSET_PUSH_FAILED',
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
      await userPreferencesRepository.put(merged)
      const leftovers = await userPreferencesRepository.listByOwner(input.ownerId, {
        includeDeleted: true
      })
      for (const row of leftovers) {
        if (row.id !== merged.id) {
          await userPreferencesRepository.hardDeleteById(row.id)
        }
      }
      const watermarkDiscard = await advanceAssetWatermarks(
        merged.updatedAt,
        input.isGenerationValid,
        flowName,
        startedAt
      )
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
          await pushRemoteSyncAssets(input.accessToken, {
            preference: toAssetPayload(local!)
          })
        } catch (error) {
          flowFail('MemorySync', flowName, startedAt, error)
          return {
            ok: false,
            errorCode: 'ASSET_PUSH_FAILED',
            ...(error instanceof Error ? { error: error.message } : {})
          }
        }
        const watermarkDiscard = await advanceAssetWatermarks(
          local!.updatedAt,
          input.isGenerationValid,
          flowName,
          startedAt
        )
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
        const watermarkDiscard = await advanceAssetWatermarks(
          remote!.updatedAt,
          input.isGenerationValid,
          flowName,
          startedAt
        )
        if (watermarkDiscard) {
          return watermarkDiscard
        }
      }
      flowOk('MemorySync', flowName, startedAt, { quadrant: 'tombstone_lww' })
      return { ok: true }
    }

    flowOk('MemorySync', flowName, startedAt, { quadrant: 'noop' })
    return { ok: true }
  } catch (error) {
    flowFail('MemorySync', flowName, startedAt, error)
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

    let pulled: Awaited<ReturnType<typeof pullRemoteSyncAssets>>
    try {
      pulled = await pullRemoteSyncAssets(input.accessToken)
    } catch (error) {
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

    const local = await userPreferencesRepository.getForSync(input.ownerId)
    const remote = pulled.preference

    if (local == null && remote == null) {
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
      const wall = new Date().toISOString()
      await patchSyncPrefs({
        assetLastPulledAt: wall,
        assetLastPushedAt: wall,
        assetPreferenceMergeBlocked: false
      })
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
      const watermarkDiscard = await advanceAssetWatermarks(
        remote.updatedAt,
        input.isGenerationValid,
        flowName,
        startedAt
      )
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
        await pushRemoteSyncAssets(input.accessToken, {
          preference: toAssetPayload(local)
        })
      } catch (error) {
        flowFail('MemorySync', flowName, startedAt, error)
        return {
          ok: false,
          errorCode: 'ASSET_PUSH_FAILED',
          ...(error instanceof Error ? { error: error.message } : {})
        }
      }
      const watermarkDiscard = await advanceAssetWatermarks(
        local.updatedAt,
        input.isGenerationValid,
        flowName,
        startedAt
      )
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
        await pushRemoteSyncAssets(input.accessToken, {
          preference: toAssetPayload(local!)
        })
      } catch (error) {
        flowFail('MemorySync', flowName, startedAt, error)
        return {
          ok: false,
          errorCode: 'ASSET_PUSH_FAILED',
          ...(error instanceof Error ? { error: error.message } : {})
        }
      }
      const watermarkDiscard = await advanceAssetWatermarks(
        local!.updatedAt,
        input.isGenerationValid,
        flowName,
        startedAt
      )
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
      const watermarkDiscard = await advanceAssetWatermarks(
        remote!.updatedAt,
        input.isGenerationValid,
        flowName,
        startedAt
      )
      if (watermarkDiscard) {
        return watermarkDiscard
      }
      flowOk('MemorySync', flowName, startedAt, { winner: 'remote' })
      return { ok: true }
    }

    flowOk('MemorySync', flowName, startedAt, { noop: true })
    return { ok: true }
  } catch (error) {
    flowFail('MemorySync', flowName, startedAt, error)
    return {
      ok: false,
      errorCode: 'ASSET_APPLY_FAILED',
      ...(error instanceof Error ? { error: error.message } : {})
    }
  }
}
