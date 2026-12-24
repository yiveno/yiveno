/**
 * 保存时回响冷却：同一旧存回响后一段时间内不再重复浮现。
 * 存 chrome.storage.local；按 memoryItemId 记时间戳；过期项读写时修剪。
 * 条目删除后 id 不再入候选池 → 冷却记录自然失效（孤儿键随过期修剪）。
 */

import { STORAGE_KEYS } from '@yiveno/types'
import {
  readChromeStorageLocal,
  writeChromeStorageLocal,
  type ChromeStorageSchema
} from '@/infrastructure/storage/chrome-storage-local'

/** 与内容门「近 7 天排除」同窗：刚回响过的旧存 7 天内不再弹。 */
export const CAPTURE_ECHO_COOLDOWN_MS = 7 * 24 * 60 * 60 * 1000

export const CAPTURE_ECHO_COOLDOWN_STORAGE_KEY = STORAGE_KEYS.CAPTURE_ECHO_COOLDOWN

/** id → 上次回响时刻（ISO）。 */
export type CaptureEchoCooldownBag = {
  byId: Record<string, string>
}

const CooldownSchema: ChromeStorageSchema<CaptureEchoCooldownBag> = {
  safeParse(value: unknown) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
      return { success: false, error: { issues: [{ message: 'not_object' }] } }
    }
    const byIdRaw = (value as Record<string, unknown>).byId
    if (!byIdRaw || typeof byIdRaw !== 'object' || Array.isArray(byIdRaw)) {
      return { success: false, error: { issues: [{ message: 'byId' }] } }
    }
    const byId: Record<string, string> = {}
    for (const [id, stamped] of Object.entries(byIdRaw as Record<string, unknown>)) {
      if (typeof id === 'string' && id.length > 0 && typeof stamped === 'string') {
        const ms = Date.parse(stamped)
        if (Number.isFinite(ms)) {
          byId[id] = new Date(ms).toISOString()
        }
      }
    }
    return { success: true, data: { byId } }
  }
}

/** 去掉已过冷却窗的条目。 */
export function pruneCaptureEchoCooldownBag(
  bag: CaptureEchoCooldownBag,
  nowMs: number = Date.now(),
  windowMs: number = CAPTURE_ECHO_COOLDOWN_MS
): CaptureEchoCooldownBag {
  const next: Record<string, string> = {}
  for (const [id, stamped] of Object.entries(bag.byId)) {
    const at = Date.parse(stamped)
    if (!Number.isFinite(at)) {
      continue
    }
    if (nowMs - at < windowMs) {
      next[id] = stamped
    }
  }
  return { byId: next }
}

/** 读冷却表（已修剪）。 */
export async function readCaptureEchoCooldownBag(): Promise<CaptureEchoCooldownBag> {
  const raw = await readChromeStorageLocal(CAPTURE_ECHO_COOLDOWN_STORAGE_KEY, CooldownSchema)
  const pruned = pruneCaptureEchoCooldownBag(raw ?? { byId: {} })
  return pruned
}

/** 某 id 是否仍在冷却期内。 */
export function isCaptureEchoOnCooldown(
  bag: CaptureEchoCooldownBag,
  memoryItemId: string,
  nowMs: number = Date.now(),
  windowMs: number = CAPTURE_ECHO_COOLDOWN_MS
): boolean {
  const stamped = bag.byId[memoryItemId]
  if (!stamped) {
    return false
  }
  const at = Date.parse(stamped)
  if (!Number.isFinite(at)) {
    return false
  }
  return nowMs - at < windowMs
}

/** 标记该旧存刚被回响（写回修剪后的表）。 */
export async function markCaptureEchoCooldown(
  memoryItemId: string,
  echoedAt: Date = new Date()
): Promise<void> {
  const id = memoryItemId.trim()
  if (!id) {
    return
  }
  const current = await readCaptureEchoCooldownBag()
  const next = pruneCaptureEchoCooldownBag({
    byId: {
      ...current.byId,
      [id]: echoedAt.toISOString()
    }
  })
  await writeChromeStorageLocal(CAPTURE_ECHO_COOLDOWN_STORAGE_KEY, next)
}
