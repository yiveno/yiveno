/**
 * 账户页设备列表被动重载判定（纯函数）。
 * 扩展 Connect / 可见性 / focus / 当前设备探测缺失 → 是否拉列表。
 */

/** 同一秒内多次触发合并为一次拉取（尾随） */
export const DEVICE_LIST_RELOAD_DEBOUNCE_MS = 1000

export type DeviceListReloadSkipReason =
  'not_signed_in' | 'loading' | 'action_in_progress' | 'trailing_pending'

export type DeviceListReloadDecision =
  | { action: 'reload' }
  | { action: 'skip'; reason: DeviceListReloadSkipReason }
  | { action: 'schedule_trailing'; delayMs: number }

export type DeviceListReloadGateInput = {
  /** 官网账户页已登录（有 session） */
  signedIn: boolean
  /** 设备列表正在加载 */
  devicesLoading: boolean
  /** 改名 / 撤销进行中的 deviceId；非空则跳过（不排尾随） */
  deviceActionId: string | null | undefined
  /**
   * 距上次实际发起重载的毫秒数。
   * `null` = 本页尚未经门禁发起过重载。
   */
  msSinceLastReload: number | null
  /** 是否已有待执行的尾随重试（有则合并，不再叠加） */
  hasPendingTrailing?: boolean
  /** 默认 {@link DEVICE_LIST_RELOAD_DEBOUNCE_MS} */
  debounceMs?: number
}

/**
 * 判定是否应发起设备列表重载（防抖尾随合并 + 操作中跳过）。
 * - 窗口内 → schedule_trailing（已有待重试则 skip trailing_pending）
 * - loading / action_in_progress → skip，不排尾随
 */
export function decideDeviceListReload(input: DeviceListReloadGateInput): DeviceListReloadDecision {
  if (!input.signedIn) {
    return { action: 'skip', reason: 'not_signed_in' }
  }
  if (input.devicesLoading) {
    return { action: 'skip', reason: 'loading' }
  }
  const actionId = input.deviceActionId?.trim() ?? ''
  if (actionId) {
    return { action: 'skip', reason: 'action_in_progress' }
  }
  const debounceMs = input.debounceMs ?? DEVICE_LIST_RELOAD_DEBOUNCE_MS
  if (
    input.msSinceLastReload !== null &&
    Number.isFinite(input.msSinceLastReload) &&
    input.msSinceLastReload < debounceMs
  ) {
    if (input.hasPendingTrailing) {
      return { action: 'skip', reason: 'trailing_pending' }
    }
    const delayMs = Math.max(0, debounceMs - input.msSinceLastReload)
    return { action: 'schedule_trailing', delayMs }
  }
  return { action: 'reload' }
}

/** 扩展 auth 桥事件：仅已登录时触发设备列表重载。 */
export function shouldReloadDevicesOnExtensionAuth(payload: { signedIn: boolean }): boolean {
  return payload.signedIn === true
}

export type ProbedDevicePresenceDecision =
  | { kind: 'present'; deviceId: string }
  | { kind: 'missing_reload'; deviceId: string }
  | { kind: 'missing_give_up'; deviceId: string }

/**
 * 当前设备探测结果相对列表的处置：
 * - 在列表 → 标当前设备
 * - 不在列表且本会话尚未为该 id 重载过 → 触发一次重载
 * - 不在列表且已重载过 → 放弃，避免循环
 */
export function decideProbedDevicePresence(input: {
  probedDeviceId: string | null | undefined
  listedDeviceIds: readonly string[]
  /** 本会话已为「探测缺失」触发过重载的 deviceId */
  alreadyReloadedForMissingDeviceId: string | null | undefined
}): ProbedDevicePresenceDecision | null {
  const deviceId = input.probedDeviceId?.trim() ?? ''
  if (!deviceId) return null
  if (input.listedDeviceIds.some(id => id === deviceId)) {
    return { kind: 'present', deviceId }
  }
  if (input.alreadyReloadedForMissingDeviceId === deviceId) {
    return { kind: 'missing_give_up', deviceId }
  }
  return { kind: 'missing_reload', deviceId }
}
