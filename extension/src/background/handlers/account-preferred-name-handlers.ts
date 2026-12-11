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

/** 把称呼写入本机 device session 缓存（跨会话问候用）。 */
async function cachePreferredNameOnDevice(preferredName: string): Promise<void> {
  const device = await getDeviceSession()
  if (!device) return
  const next = preferredName.trim()
  const { preferredName: _ignored, ...rest } = device
  await setDeviceSession(next ? { ...rest, preferredName: next } : rest)
}

/**
 * 登录后拉远端称呼写入本机缓存。
 * 失败只 warn；不挡主路径。本机旧 userSettings.preferredName **不**上传覆盖账号。
 */
export async function refreshPreferredNameCacheQuietly(): Promise<void> {
  const startedAt = flowStart('Account', '静默刷新称呼缓存')
  try {
    const gate = await requireDeviceAccess()
    if (!gate.ok) return
    const preferredName = await fetchAccountPreferredName(gate.accessToken)
    await cachePreferredNameOnDevice(preferredName)
    flowOk('Account', '静默刷新称呼缓存', startedAt, {
      empty: preferredName.length === 0
    })
  } catch (error) {
    flowFail('Account', '静默刷新称呼缓存', startedAt, error)
  }
}

/** GET_PREFERRED_NAME — 优先拉远端；失败可回落本机缓存。 */
export async function handleGetPreferredName(): Promise<GetPreferredNameResponse> {
  const startedAt = flowStart('Account', 'GET_PREFERRED_NAME')
  try {
    const gate = await requireDeviceAccess()
    if (!gate.ok) {
      flowFail('Account', 'GET_PREFERRED_NAME', startedAt, { errorCode: gate.errorCode })
      return { ok: false, errorCode: gate.errorCode }
    }
    try {
      const preferredName = await fetchAccountPreferredName(gate.accessToken)
      await cachePreferredNameOnDevice(preferredName)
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
    const gate = await requireDeviceAccess()
    if (!gate.ok) {
      flowFail('Account', 'UPDATE_PREFERRED_NAME', startedAt, { errorCode: gate.errorCode })
      return { ok: false, errorCode: gate.errorCode }
    }
    const preferredName = await updateAccountPreferredName(gate.accessToken, payload.preferredName)
    await cachePreferredNameOnDevice(preferredName)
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
