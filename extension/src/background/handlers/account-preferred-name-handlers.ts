/**
 * 账号称呼：读缓存 / 拉远端 / 更新并写回 device session。
 */

import type {
  GetPreferredNameResponse,
  UpdatePreferredNameResponse
} from '@/core/messaging/account-sync-messages'
import { normalizePreferredName } from '@/core/identity/preferred-name'
import {
  fetchAccountPreferredName,
  updateAccountPreferredName
} from '@/infrastructure/identity/account-profile-api-client'
import {
  captureAccountSessionContext,
  shouldDiscardStaleSessionWrite
} from '@/infrastructure/auth/session-epoch-guard'
import {
  getDeviceSession,
  setDeviceSession
} from '@/infrastructure/identity/device-session-service'
import { getWorkerApiAccessToken } from '@/infrastructure/identity/worker-api-access-token'
import { FetchFailureError } from '@/infrastructure/logging/fetch-failure'
import { flowFail, flowOk, flowStart } from '@/infrastructure/logging/flow-log'

function mapFailure(error: unknown): { errorCode: 'PREFERRED_NAME_UPDATE_FAILED'; error?: string } {
  if (error instanceof FetchFailureError) {
    return { errorCode: 'PREFERRED_NAME_UPDATE_FAILED', error: error.message }
  }
  return {
    errorCode: 'PREFERRED_NAME_UPDATE_FAILED',
    ...(error instanceof Error ? { error: error.message } : {})
  }
}

/** 有 device session 即可（含匿名试用）；无会话 → 未登录。 */
async function requireDeviceAccess(): Promise<
  { ok: true; accessToken: string } | { ok: false; errorCode: 'PREFERRED_NAME_NOT_SIGNED_IN' }
> {
  const device = await getDeviceSession()
  if (!device?.deviceToken) {
    return { ok: false, errorCode: 'PREFERRED_NAME_NOT_SIGNED_IN' }
  }
  const accessToken = await getWorkerApiAccessToken()
  if (!accessToken) {
    return { ok: false, errorCode: 'PREFERRED_NAME_NOT_SIGNED_IN' }
  }
  return { ok: true, accessToken }
}

/**
 * 把称呼写入本机 device session 缓存（跨会话问候用）。
 * @returns 是否已写入；会话代际失效或 userId 不一致时 false（丢弃）。
 */
async function cachePreferredNameOnDevice(
  preferredName: string,
  sessionCtx: Awaited<ReturnType<typeof captureAccountSessionContext>>
): Promise<boolean> {
  if (await shouldDiscardStaleSessionWrite('preferred_name_cache', sessionCtx)) {
    return false
  }
  const device = await getDeviceSession()
  if (!device) return false
  // 写前核对 device.userId 与捕获 accountId 一致
  if (sessionCtx.accountId !== null && device.userId !== sessionCtx.accountId) {
    return false
  }
  // 读完前置状态后再做最终同步 epoch 校验，紧接写
  if (await shouldDiscardStaleSessionWrite('preferred_name_cache_pre_write', sessionCtx)) {
    return false
  }
  const next = preferredName.trim()
  const { preferredName: _ignored, ...rest } = device
  await setDeviceSession(next ? { ...rest, preferredName: next } : rest)
  return true
}

/** GET_PREFERRED_NAME — 优先拉远端；失败可回落本机缓存。 */
export async function handleGetPreferredName(): Promise<GetPreferredNameResponse> {
  const startedAt = flowStart('Account', 'GET_PREFERRED_NAME')
  try {
    // 读 accessToken 之前先捕获 sessionCtx
    const sessionCtx = await captureAccountSessionContext()
    const gate = await requireDeviceAccess()
    if (!gate.ok) {
      flowFail('Account', 'GET_PREFERRED_NAME', startedAt, { errorCode: gate.errorCode })
      return { ok: false, errorCode: gate.errorCode }
    }
    try {
      const preferredName = await fetchAccountPreferredName(gate.accessToken)
      await cachePreferredNameOnDevice(preferredName, sessionCtx)
      flowOk('Account', 'GET_PREFERRED_NAME', startedAt, {
        empty: preferredName.length === 0,
        source: 'remote'
      })
      return { ok: true, preferredName }
    } catch (remoteError) {
      const cached = (await getDeviceSession())?.preferredName
      const preferredName = normalizePreferredName(cached ?? '')
      flowOk('Account', 'GET_PREFERRED_NAME', startedAt, {
        empty: preferredName.length === 0,
        source: 'cache',
        remoteError: remoteError instanceof Error ? remoteError.message : String(remoteError)
      })
      return { ok: true, preferredName }
    }
  } catch (error) {
    flowFail('Account', 'GET_PREFERRED_NAME', startedAt, error)
    return { ok: false, ...mapFailure(error) }
  }
}

/** UPDATE_PREFERRED_NAME — PATCH 远端；失败不改缓存。 */
export async function handleUpdatePreferredName(payload: {
  preferredName: string
}): Promise<UpdatePreferredNameResponse> {
  const startedAt = flowStart('Account', 'UPDATE_PREFERRED_NAME')
  try {
    const sessionCtx = await captureAccountSessionContext()
    const gate = await requireDeviceAccess()
    if (!gate.ok) {
      flowFail('Account', 'UPDATE_PREFERRED_NAME', startedAt, { errorCode: gate.errorCode })
      return { ok: false, errorCode: gate.errorCode }
    }
    const preferredName = await updateAccountPreferredName(gate.accessToken, payload.preferredName)
    await cachePreferredNameOnDevice(preferredName, sessionCtx)
    flowOk('Account', 'UPDATE_PREFERRED_NAME', startedAt, {
      empty: preferredName.length === 0,
      length: preferredName.length
    })
    return { ok: true, preferredName }
  } catch (error) {
    flowFail('Account', 'UPDATE_PREFERRED_NAME', startedAt, error)
    return { ok: false, ...mapFailure(error) }
  }
}
