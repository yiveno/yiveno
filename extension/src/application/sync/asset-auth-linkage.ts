/**
 * Asset 通道 401 / 403 pro_required 与摘录增量同口径联动（P1-08）。
 */

import { maybeEnqueueFormalSession401Remap } from '@/application/auth/formal-session-401-remap'
import { FetchFailureError } from '@/infrastructure/logging/fetch-failure'
import { enforceSyncRequiresPro } from '@/infrastructure/identity/subscription-service'

/** 确定性鉴权/权益失败 → remap 或关同步；其它错误零副作用。 */
export async function applyAssetAuthLinkage(error: unknown): Promise<void> {
  if (!(error instanceof FetchFailureError) || error.failureKind !== 'http') {
    return
  }
  if (error.status === 401) {
    await maybeEnqueueFormalSession401Remap(error)
    return
  }
  if (error.status === 403 && error.message === 'pro_required') {
    await enforceSyncRequiresPro({ serverProRequired: true })
  }
}
