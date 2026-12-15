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

/** 捕获当前 binding + epoch（异步路径入口调用）。 */
export async function captureAccountSessionContext(): Promise<SessionEpochContext> {
  const binding = await getAccountBinding()
  return captureSessionEpochContext(binding?.accountId ?? null)
}

/**
 * 校验上下文是否仍为当前会话。
 * epoch 变或 accountId 与当前 binding 不一致 → 失效。
 */
export async function isAccountSessionContextCurrent(ctx: SessionEpochContext): Promise<boolean> {
  if (!isSessionEpochCurrent(ctx.epoch)) {
    return false
  }
  const binding = await getAccountBinding()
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
