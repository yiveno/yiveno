/**
 * 账号称呼：读缓存 / 经 account.context 拉远端 / 更新并写回独立信封。
 */

import type {
  GetPreferredNameResponse,
  UpdatePreferredNameResponse
} from '@/core/messaging/account-sync-messages'
import { normalizePreferredName } from '@/core/identity/preferred-name'
import { parseForceFreshReason } from '@/core/data-service/force-fresh-reason'
import { updateAccountPreferredName } from '@/infrastructure/identity/account-profile-api-client'
import {
  captureAccountSessionContext,
  shouldDiscardStaleSessionWrite
} from '@/infrastructure/auth/session-epoch-guard'
import { getDeviceSession } from '@/infrastructure/identity/device-session-service'
import { getWorkerApiAccessToken } from '@/infrastructure/identity/worker-api-access-token'
import {
  getPreferredNameSnapshot,
  resolveAccountContext,
  setPreferredNameSnapshot
} from '@/infrastructure/data-service/account-context-service'
import { maybeEnqueueFormalSession401Remap } from '@/application/auth/formal-session-401-remap'
import { AccountContextHttpError } from '@/infrastructure/data-service/account-context-api-client'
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

/** 有 device session 即可；无会话 → 未登录。 */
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
 * 写称呼信封（跨会话问候用）。
 * @returns 是否已写入；会话代际失效时 false。
 */
async function cachePreferredName(
  preferredName: string,
  sessionCtx: Awaited<ReturnType<typeof captureAccountSessionContext>>
): Promise<boolean> {
  if (await shouldDiscardStaleSessionWrite('preferred_name_cache', sessionCtx)) {
    return false
  }
  const device = await getDeviceSession()
  if (!device) return false
  if (sessionCtx.accountId !== null && device.userId !== sessionCtx.accountId) {
    return false
  }
  if (await shouldDiscardStaleSessionWrite('preferred_name_cache_pre_write', sessionCtx)) {
    return false
  }
  await setPreferredNameSnapshot(preferredName)
  return true
}

/** GET_PREFERRED_NAME — 经 account.context 协调核；热快照零网络。 */
export async function handleGetPreferredName(payload?: {
  refresh?: boolean
  forceReason?: string
}): Promise<GetPreferredNameResponse> {
  const startedAt = flowStart('Account', 'GET_PREFERRED_NAME')
  try {
    const gate = await requireDeviceAccess()
    if (!gate.ok) {
      flowFail('Account', 'GET_PREFERRED_NAME', startedAt, { errorCode: gate.errorCode })
      return { ok: false, errorCode: gate.errorCode }
    }
    const force = Boolean(payload?.refresh)
    const forceReason = force
      ? (parseForceFreshReason(payload?.forceReason) ?? 'user_explicit_retry')
      : undefined
    try {
      const resolved = await resolveAccountContext({
        force,
        ...(forceReason ? { forceReason } : {}),
        hasVisibleSubscriber: true
      })
      if (resolved.data.preferredName === null && resolved.data.preferredNameError) {
        // 字段失败：回落本机信封，不得把已确认身份打掉
        const cached = await getPreferredNameSnapshot()
        flowOk('Account', 'GET_PREFERRED_NAME', startedAt, {
          empty: cached.length === 0,
          source: 'cache_field_error',
          fieldError: resolved.data.preferredNameError,
          networked: resolved.networked
        })
        return { ok: true, preferredName: cached }
      }
      const preferredName = normalizePreferredName(resolved.data.preferredName ?? '')
      flowOk('Account', 'GET_PREFERRED_NAME', startedAt, {
        empty: preferredName.length === 0,
        source: resolved.networked ? 'remote' : 'cache',
        networked: resolved.networked
      })
      return { ok: true, preferredName }
    } catch (remoteError) {
      if (remoteError instanceof AccountContextHttpError && remoteError.status === 401) {
        flowFail('Account', 'GET_PREFERRED_NAME', startedAt, remoteError)
        return { ok: false, errorCode: 'PREFERRED_NAME_NOT_SIGNED_IN' }
      }
      // 与订阅路径对齐：代际失效 → ok false
      if (
        remoteError instanceof Error &&
        remoteError.message === 'session_generation_invalidated'
      ) {
        flowFail('Account', 'GET_PREFERRED_NAME', startedAt, remoteError)
        return {
          ok: false,
          errorCode: 'PREFERRED_NAME_UPDATE_FAILED',
          error: 'session_generation_invalidated'
        }
      }
      const preferredName = await getPreferredNameSnapshot()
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
    await cachePreferredName(preferredName, sessionCtx)
    flowOk('Account', 'UPDATE_PREFERRED_NAME', startedAt, {
      empty: preferredName.length === 0,
      length: preferredName.length
    })
    return { ok: true, preferredName }
  } catch (error) {
    // 401 → 既有 device_invalid 串行回迁；网络不确定不清登录
    await maybeEnqueueFormalSession401Remap(error)
    flowFail('Account', 'UPDATE_PREFERRED_NAME', startedAt, error)
    return { ok: false, ...mapFailure(error) }
  }
}
