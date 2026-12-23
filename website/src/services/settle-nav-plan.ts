/**
 * 官网顶栏档位落定：会话已建立且 nav-pro 缓存未写时，主动拉订阅并写缓存。
 * 超时 / 失败不写假 Free 缓存；由调用方退出 pending 骨架。
 */
import { loadUserSubscription, type SubscriptionLoadResult } from './subscription'
import { writeNavIsProCacheOnVerified } from './nav-pro-badge-cache'

/** 顶栏 settle 超时（毫秒）；超时退出骨架，不无限 pending。 */
export const NAV_PLAN_SETTLE_TIMEOUT_MS = 8_000

export type NavPlanSettleOutcome =
  { status: 'ok'; isPro: boolean } | { status: 'error'; errorCode: string }

type TimedOut = { timedOut: true }

function isTimedOut(value: SubscriptionLoadResult | TimedOut): value is TimedOut {
  return 'timedOut' in value
}

/**
 * 拉 `/api/website/subscription` 落定档位；成功写 userId 绑定缓存。
 * `load` / `timeoutMs` 可注入便于单测。
 */
export async function settleNavPlan(input: {
  accessToken: string
  userId: string
  load?: (token: string) => Promise<SubscriptionLoadResult>
  timeoutMs?: number
}): Promise<NavPlanSettleOutcome> {
  const load = input.load ?? loadUserSubscription
  const timeoutMs = input.timeoutMs ?? NAV_PLAN_SETTLE_TIMEOUT_MS
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    const raced = await Promise.race([
      load(input.accessToken),
      new Promise<TimedOut>(resolve => {
        timer = setTimeout(() => resolve({ timedOut: true }), timeoutMs)
      })
    ])
    if (isTimedOut(raced)) {
      return { status: 'error', errorCode: 'timeout' }
    }
    if (raced.status === 'ok') {
      writeNavIsProCacheOnVerified(raced.isPro, input.userId)
      return { status: 'ok', isPro: raced.isPro }
    }
    return { status: 'error', errorCode: raced.errorCode }
  } catch {
    return { status: 'error', errorCode: 'network_error' }
  } finally {
    if (timer !== undefined) {
      clearTimeout(timer)
    }
  }
}
