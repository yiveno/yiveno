/**
 * Session Epoch 写回守卫：异步开始时捕获，写 storage / IDB 前校验。
 * 校验失败 = 正常竞态，info 级日志，不写、不 emit、不弹 UI。
 */

import {
  captureSessionEpochContext,
  getSessionEpoch,
  isSessionEpochCurrent,
  type SessionEpochContext
} from '@/core/identity/session-epoch'
import { getAccountBinding } from '@/infrastructure/identity/local-profile-service'
import { logger } from '@/infrastructure/logging/logger'

/**
 * 捕获当前 binding + epoch。
 * 先同步记下 epoch，再 await binding；返回前复检 epoch。
 * 若 await 间隙 bump：返回必然失效的上下文（旧 epoch + 读到的 accountId），
 * 不得拼出「旧 accountId + 新 epoch」。
 */
export async function captureAccountSessionContext(): Promise<SessionEpochContext> {
  const epochAtStart = getSessionEpoch()
  const binding = await getAccountBinding()
  const accountId = binding?.accountId ?? null
  if (!isSessionEpochCurrent(epochAtStart)) {
    // 代际已变：保留捕获时的 epoch，使后续 isCurrent 必然失败
    return { epoch: epochAtStart, accountId }
  }
  return captureSessionEpochContext(accountId)
}

/**
 * 校验上下文是否仍为当前会话。
 * await binding 后再同步复检 epoch；两次都通过才放行。
 */
export async function isAccountSessionContextCurrent(ctx: SessionEpochContext): Promise<boolean> {
  if (!isSessionEpochCurrent(ctx.epoch)) {
    return false
  }
  const binding = await getAccountBinding()
  if (!isSessionEpochCurrent(ctx.epoch)) {
    return false
  }
  const currentId = binding?.accountId ?? null
  return currentId === ctx.accountId
}

/**
 * 写回前守卫：失效则 info 日志并返回 true（调用方应丢弃结果）。
 */
export async function shouldDiscardStaleSessionWrite(
  resource: string,
  ctx: SessionEpochContext
): Promise<boolean> {
  if (await isAccountSessionContextCurrent(ctx)) {
    return false
  }
  logger.info('Auth', '会话代际失效，丢弃写回', {
    resource,
    capturedEpoch: ctx.epoch,
    currentEpoch: getSessionEpoch(),
    capturedAccountId: ctx.accountId
  })
  return true
}

/**
 * 同步 epoch 守卫（无 accountId 异步读；用于模块级内存缓存写回）。
 * 账号切换路径必先 bump，故仅比 epoch 足够。
 */
export function shouldDiscardStaleEpochWrite(resource: string, epochAtStart: number): boolean {
  if (isSessionEpochCurrent(epochAtStart)) {
    return false
  }
  logger.info('Auth', '会话代际失效，丢弃写回', {
    resource,
    capturedEpoch: epochAtStart,
    currentEpoch: getSessionEpoch()
  })
  return true
}
