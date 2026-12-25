/**
 * 扩展设置：设备列表 / 改名 / 撤销其它设备 / 打开计费 portal。
 */

import type {
  AccountDeviceListItem,
  CreateBillingPortalSessionResponse,
  ListAccountDevicesResponse,
  RenameAccountDeviceResponse,
  RevokeAccountDeviceResponse
} from '@/core/messaging/account-sync-messages'
import {
  fetchAccountDevices,
  renameAccountDeviceRemote,
  revokeAccountDeviceRemote,
  type AccountDeviceRow
} from '@/infrastructure/identity/account-devices-api-client'
import { maybeEnqueueFormalSession401Remap } from '@/application/auth/formal-session-401-remap'
import { createBillingPortalSession } from '@/infrastructure/identity/billing-portal-api-client'
import { getDeviceSession } from '@/infrastructure/identity/device-session-service'
import { getWorkerApiAccessToken } from '@/infrastructure/identity/worker-api-access-token'
import { FetchFailureError } from '@/infrastructure/logging/fetch-failure'
import { flowFail, flowOk, flowStart } from '@/infrastructure/logging/flow-log'
import { navigateTabToUrl } from '@/infrastructure/browser/navigate-tab'

function toListItem(row: AccountDeviceRow, currentDeviceId: string | null): AccountDeviceListItem {
  return {
    ...row,
    isCurrent: Boolean(currentDeviceId && currentDeviceId === row.deviceId)
  }
}

/**
 * 设备 API 失败 → 稳定 error + 可区分 detail（UI 按 detail 诚实归因，禁止一律 load_failed）。
 * detail 约定：offline | anonymous_not_allowed | invalid_token | missing_authorization |
 * auth_unavailable | kv_unavailable | kv_not_configured | 其它 Worker error / http_N。
 */
function mapDeviceFailure(error: unknown): { errorCode: 'ACCOUNT_DEVICES_FAILED'; error?: string } {
  if (error instanceof FetchFailureError) {
    if (error.failureKind === 'network' || error.failureKind === 'timeout') {
      return { errorCode: 'ACCOUNT_DEVICES_FAILED', error: 'offline' }
    }
    const code = error.message.trim()
    return {
      errorCode: 'ACCOUNT_DEVICES_FAILED',
      error: code || `http_${error.status ?? 0}`
    }
  }
  return {
    errorCode: 'ACCOUNT_DEVICES_FAILED',
    ...(error instanceof Error ? { error: error.message } : {})
  }
}

/** 正式登录才可管设备；匿名 / 未登录拒绝。 */
async function requireFormalDeviceAccess(): Promise<
  | { ok: true; accessToken: string; currentDeviceId: string | null }
  | { ok: false; errorCode: 'ACCOUNT_DEVICES_NOT_SIGNED_IN' }
> {
  const device = await getDeviceSession()
  if (!device?.deviceToken) {
    return { ok: false, errorCode: 'ACCOUNT_DEVICES_NOT_SIGNED_IN' }
  }
  const accessToken = await getWorkerApiAccessToken()
  if (!accessToken) {
    return { ok: false, errorCode: 'ACCOUNT_DEVICES_NOT_SIGNED_IN' }
  }
  return {
    ok: true,
    accessToken,
    currentDeviceId: device.deviceId
  }
}

/** LIST_ACCOUNT_DEVICES */
export async function handleListAccountDevices(): Promise<ListAccountDevicesResponse> {
  const startedAt = flowStart('Account', 'LIST_ACCOUNT_DEVICES')
  try {
    const gate = await requireFormalDeviceAccess()
    if (!gate.ok) {
      flowFail('Account', 'LIST_ACCOUNT_DEVICES', startedAt, {
        errorCode: gate.errorCode
      })
      return { ok: false, errorCode: gate.errorCode }
    }
    const rows = await fetchAccountDevices(gate.accessToken)
    const devices = rows.map(row => toListItem(row, gate.currentDeviceId))
    flowOk('Account', 'LIST_ACCOUNT_DEVICES', startedAt, {
      count: devices.length,
      currentDeviceId: gate.currentDeviceId
    })
    return {
      ok: true,
      devices,
      currentDeviceId: gate.currentDeviceId
    }
  } catch (error) {
    // 401 → 既有 device_invalid 串行回迁；网络不确定不清登录
    await maybeEnqueueFormalSession401Remap(error)
    flowFail('Account', 'LIST_ACCOUNT_DEVICES', startedAt, error)
    return { ok: false, ...mapDeviceFailure(error) }
  }
}

/** RENAME_ACCOUNT_DEVICE */
export async function handleRenameAccountDevice(payload: {
  deviceId: string
  name: string
}): Promise<RenameAccountDeviceResponse> {
  const startedAt = flowStart('Account', 'RENAME_ACCOUNT_DEVICE', {
    deviceId: payload.deviceId
  })
  try {
    const gate = await requireFormalDeviceAccess()
    if (!gate.ok) {
      return { ok: false, errorCode: gate.errorCode }
    }
    const trimmed = payload.name.trim()
    if (!trimmed || trimmed.length > 64) {
      return { ok: false, errorCode: 'ACCOUNT_DEVICES_FAILED', error: 'invalid_name' }
    }
    const updated = await renameAccountDeviceRemote(gate.accessToken, payload.deviceId, trimmed)
    const device = updated
      ? toListItem(updated, gate.currentDeviceId)
      : toListItem(
          {
            deviceId: payload.deviceId.trim(),
            name: trimmed,
            platform: '',
            lastSeenAt: '',
            createdAt: '',
            extensionId: null,
            browserVersion: null
          },
          gate.currentDeviceId
        )
    flowOk('Account', 'RENAME_ACCOUNT_DEVICE', startedAt, {
      deviceId: device.deviceId
    })
    return { ok: true, device }
  } catch (error) {
    // 401 → 既有 device_invalid 串行回迁；网络不确定不清登录
    await maybeEnqueueFormalSession401Remap(error)
    flowFail('Account', 'RENAME_ACCOUNT_DEVICE', startedAt, error)
    return { ok: false, ...mapDeviceFailure(error) }
  }
}

/** REVOKE_ACCOUNT_DEVICE — 禁止撤当前设备（走退出）。 */
export async function handleRevokeAccountDevice(payload: {
  deviceId: string
}): Promise<RevokeAccountDeviceResponse> {
  const startedAt = flowStart('Account', 'REVOKE_ACCOUNT_DEVICE', {
    deviceId: payload.deviceId
  })
  try {
    const gate = await requireFormalDeviceAccess()
    if (!gate.ok) {
      return { ok: false, errorCode: gate.errorCode }
    }
    const targetId = payload.deviceId.trim()
    if (!targetId) {
      return { ok: false, errorCode: 'ACCOUNT_DEVICES_FAILED', error: 'missing_device_id' }
    }
    if (gate.currentDeviceId && targetId === gate.currentDeviceId) {
      return {
        ok: false,
        errorCode: 'ACCOUNT_DEVICES_FAILED',
        error: 'cannot_revoke_current_device'
      }
    }
    await revokeAccountDeviceRemote(gate.accessToken, targetId)
    flowOk('Account', 'REVOKE_ACCOUNT_DEVICE', startedAt, { deviceId: targetId })
    return { ok: true, revokedDeviceId: targetId }
  } catch (error) {
    await maybeEnqueueFormalSession401Remap(error)
    flowFail('Account', 'REVOKE_ACCOUNT_DEVICE', startedAt, error)
    return { ok: false, ...mapDeviceFailure(error) }
  }
}

/** CREATE_BILLING_PORTAL_SESSION — 取短时链接并新开标签。 */
export async function handleCreateBillingPortalSession(): Promise<CreateBillingPortalSessionResponse> {
  const startedAt = flowStart('Subscription', 'CREATE_BILLING_PORTAL_SESSION')
  try {
    const device = await getDeviceSession()
    if (!device?.deviceToken) {
      return { ok: false, errorCode: 'BILLING_PORTAL_FAILED', error: 'not_signed_in' }
    }
    const accessToken = await getWorkerApiAccessToken()
    if (!accessToken) {
      return { ok: false, errorCode: 'BILLING_PORTAL_FAILED', error: 'not_signed_in' }
    }
    const portalUrl = await createBillingPortalSession(accessToken)
    await navigateTabToUrl(portalUrl, 'newForegroundTab')
    flowOk('Subscription', 'CREATE_BILLING_PORTAL_SESSION', startedAt, {})
    return { ok: true, portalUrl }
  } catch (error) {
    await maybeEnqueueFormalSession401Remap(error)
    flowFail('Subscription', 'CREATE_BILLING_PORTAL_SESSION', startedAt, error)
    if (error instanceof FetchFailureError) {
      if (error.message === 'not_pro' || error.message === 'anonymous_not_allowed') {
        return { ok: false, errorCode: 'BILLING_PORTAL_NOT_PRO', error: error.message }
      }
      return { ok: false, errorCode: 'BILLING_PORTAL_FAILED', error: error.message }
    }
    return {
      ok: false,
      errorCode: 'BILLING_PORTAL_FAILED',
      ...(error instanceof Error ? { error: error.message } : {})
    }
  }
}
