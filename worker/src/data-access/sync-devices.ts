/**
 * 同步设备水位表（sync_devices）数据访问。
 * 扩展 pull 成功后上报水位；云端墓碑物理回收前校验全部活跃设备已拉过 deleted_at。
 */

import type { SupabaseClient } from '@supabase/supabase-js'

import { createSupabaseClient } from './supabase'
import type { Env } from '../types/env'
import { error as logErrorMessage, info } from '../utils/logger'

export interface SyncDeviceRow {
  owner_id: string
  device_id: string
  last_pull_watermark: string
  last_seen_at: string
}

type SyncDeviceClient = Pick<SupabaseClient, 'from'>

function requireClient(env: Env): SupabaseClient {
  const client = createSupabaseClient(env)
  if (!client) {
    throw new Error('supabase_not_configured')
  }
  return client
}

function toIsoDateTime(value: string): string {
  const ms = Date.parse(value)
  if (Number.isNaN(ms)) {
    throw new Error(`invalid_datetime:${value}`)
  }
  return new Date(ms).toISOString()
}

/**
 * 上报设备 pull 水位（单调不回退：若已有更高水位则保留更高水位，仅刷新 last_seen_at）。
 */
export async function upsertSyncDeviceWatermark(
  env: Env,
  input: {
    ownerId: string
    deviceId: string
    lastPullWatermark: string
    lastSeenAt?: string
  }
): Promise<{ deviceId: string; lastPullWatermark: string; lastSeenAt: string }> {
  const supabase = requireClient(env)
  const incomingWatermark = toIsoDateTime(input.lastPullWatermark)
  const lastSeenAt = toIsoDateTime(input.lastSeenAt ?? new Date().toISOString())

  const { data: existing, error: readError } = await supabase
    .from('sync_devices')
    .select('last_pull_watermark')
    .eq('owner_id', input.ownerId)
    .eq('device_id', input.deviceId)
    .maybeSingle()

  if (readError) {
    logErrorMessage('[SyncDevices] 读取设备水位失败', {
      detail: readError.message,
      ownerId: input.ownerId,
      deviceId: input.deviceId
    })
    throw new Error('sync_device_watermark_failed')
  }

  let effectiveWatermark = incomingWatermark
  if (
    existing &&
    typeof (existing as { last_pull_watermark?: unknown }).last_pull_watermark === 'string'
  ) {
    try {
      const existingIso = toIsoDateTime(
        (existing as { last_pull_watermark: string }).last_pull_watermark
      )
      if (Date.parse(existingIso) > Date.parse(incomingWatermark)) {
        effectiveWatermark = existingIso
      }
    } catch {
      // 损坏旧值则用新值覆盖
    }
  }

  const row: SyncDeviceRow = {
    owner_id: input.ownerId,
    device_id: input.deviceId,
    last_pull_watermark: effectiveWatermark,
    last_seen_at: lastSeenAt
  }

  const { error: upsertError } = await supabase
    .from('sync_devices')
    .upsert(row, { onConflict: 'owner_id,device_id' })

  if (upsertError) {
    logErrorMessage('[SyncDevices] 写入设备水位失败', {
      detail: upsertError.message,
      ownerId: input.ownerId,
      deviceId: input.deviceId
    })
    throw new Error('sync_device_watermark_failed')
  }

  info('[SyncDevices] 水位已上报', {
    ownerId: input.ownerId,
    deviceId: input.deviceId,
    lastPullWatermark: effectiveWatermark
  })

  return {
    deviceId: input.deviceId,
    lastPullWatermark: effectiveWatermark,
    lastSeenAt
  }
}

/** 列出某 owner 全部设备水位行。 */
export async function listSyncDevicesForOwner(
  client: SyncDeviceClient,
  ownerId: string
): Promise<SyncDeviceRow[]> {
  const { data, error } = await client
    .from('sync_devices')
    .select('owner_id, device_id, last_pull_watermark, last_seen_at')
    .eq('owner_id', ownerId)

  if (error) {
    logErrorMessage('[SyncDevices] 列出设备失败', {
      detail: error.message,
      ownerId
    })
    throw new Error('sync_devices_read_failed')
  }

  return ((data as SyncDeviceRow[] | null) ?? []).map(row => ({
    owner_id: row.owner_id,
    device_id: row.device_id,
    last_pull_watermark: row.last_pull_watermark,
    last_seen_at: row.last_seen_at
  }))
}

/**
 * 判断某 owner 的一条墓碑（deletedAtIso）是否已被全部活跃设备确认：
 * - 活跃设备定义：last_seen_at >= activeCutoffIso（超留存期未见的设备视为已确认不阻挡回收）
 * - 无设备记录或全部设备已超留存期未见 → 视为已确认（true）
 * - 否则要求全部活跃设备均满足 last_pull_watermark > deletedAtIso
 */
export function isOwnerTombstoneConfirmedByDevices(
  devices: readonly Pick<SyncDeviceRow, 'last_pull_watermark' | 'last_seen_at'>[],
  deletedAtIso: string,
  activeCutoffIso: string
): boolean {
  const deletedMs = Date.parse(deletedAtIso)
  const cutoffMs = Date.parse(activeCutoffIso)
  if (!Number.isFinite(deletedMs) || !Number.isFinite(cutoffMs)) {
    return false
  }

  const activeDevices = devices.filter(device => {
    const seenMs = Date.parse(device.last_seen_at)
    return Number.isFinite(seenMs) && seenMs >= cutoffMs
  })

  if (activeDevices.length === 0) {
    return true
  }

  return activeDevices.every(device => {
    const watermarkMs = Date.parse(device.last_pull_watermark)
    return Number.isFinite(watermarkMs) && watermarkMs > deletedMs
  })
}
