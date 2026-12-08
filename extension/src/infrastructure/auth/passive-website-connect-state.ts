/**
 * 被动官网接通尝试态（chrome.storage.session）。
 * 用于匿名试用 → 官网已登录时自动接通的 TTL / 冷却 / mismatch 记忆，避免循环抢焦点。
 */

import { z } from 'zod'

import {
  readChromeStorageSession,
  writeChromeStorageSession
} from '@/infrastructure/storage/chrome-storage-session'

/** session 键：最近一次被动接通尝试 */
export const PASSIVE_WEBSITE_CONNECT_ATTEMPT_KEY = 'yiveno:passive_website_connect_attempt'

/** started 态窗口：同 pairKey 内不重复开跑 */
export const PASSIVE_CONNECT_STARTED_TTL_MS = 60_000

/** failed 态冷却：同 pairKey 失败后暂不重试 */
export const PASSIVE_CONNECT_FAILURE_COOLDOWN_MS = 300_000

const PassiveWebsiteConnectAttemptSchema = z.object({
  pairKey: z.string().min(1), // 匿名 device userId | 官网 userId（或 probe）
  at: z.number().finite(), // 记录时刻（ms）
  outcome: z.enum([
    'started', // 已开始接通，等待终态
    'ok', // 接通成功
    'failed', // 超时 / 硬失败 / probe 未登录
    'mismatch' // 账号冲突（cancelled）
  ])
})

export type PassiveWebsiteConnectAttempt = z.infer<typeof PassiveWebsiteConnectAttemptSchema>

/**
 * 构造被动接通 pairKey。
 * websiteUserId 为空（仅 probe 知已登录）时后缀用 `probe`。
 */
export function buildPassiveConnectPairKey(anonymousUserId: string, websiteUserId: string): string {
  const websitePart = websiteUserId.trim() || 'probe'
  return `${anonymousUserId.trim()}|${websitePart}`
}

/**
 * 是否应跳过本次被动接通。
 * attempt 为空或 pairKey 不一致 → 不跳；started TTL / failed 冷却；
 * mismatch：pairKey 以 `|probe` 结尾按 failed 冷却，其余永久跳；ok 不跳（真实 device 前置会挡住）。
 */
export function shouldSkipPassiveConnectAttempt(
  attempt: PassiveWebsiteConnectAttempt | null,
  pairKey: string,
  now: number
): boolean {
  if (attempt === null || attempt.pairKey !== pairKey) {
    return false
  }
  if (attempt.outcome === 'started') {
    return now - attempt.at < PASSIVE_CONNECT_STARTED_TTL_MS
  }
  if (attempt.outcome === 'failed') {
    return now - attempt.at < PASSIVE_CONNECT_FAILURE_COOLDOWN_MS
  }
  if (attempt.outcome === 'mismatch') {
    // probe 无桥态换号：mismatch 只冷却，避免永久挡后续接通
    if (pairKey.endsWith('|probe')) {
      return now - attempt.at < PASSIVE_CONNECT_FAILURE_COOLDOWN_MS
    }
    return true
  }
  // ok：不跳过（通常真实账号已短路）
  return false
}

/** 读最近一次被动接通尝试；损坏或缺失 → null */
export async function readPassiveWebsiteConnectAttempt(): Promise<PassiveWebsiteConnectAttempt | null> {
  return readChromeStorageSession(
    PASSIVE_WEBSITE_CONNECT_ATTEMPT_KEY,
    PassiveWebsiteConnectAttemptSchema
  )
}

/** 写被动接通尝试态 */
export async function writePassiveWebsiteConnectAttempt(
  attempt: PassiveWebsiteConnectAttempt
): Promise<void> {
  await writeChromeStorageSession(PASSIVE_WEBSITE_CONNECT_ATTEMPT_KEY, attempt)
}
