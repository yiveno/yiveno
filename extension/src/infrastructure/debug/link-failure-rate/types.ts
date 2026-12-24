/**
 * 链路失败率探针：类型与持久态（纯类型，可单测）。
 */

import type { LinkFailureRateLinkName } from '@/infrastructure/dev-hooks/link-failure-rate-hook'

export type { LinkFailureRateLinkName }

/** 预期失败族（不计入分子分母，只备查计数） */
export type LinkExpectedFailureFamily = 'offline' | 'aborted' | 'quota' | 'auth' | 'localhost_down'

/** 单次有效样本 */
export type LinkFailureRateSample = {
  ok: boolean
  /** 计入窗内的失败 cause；成功为 null */
  cause: string | null
  httpStatus?: number
  at: number
}

/** 单链路滚动窗态 */
export type LinkFailureRateLinkState = {
  samples: LinkFailureRateSample[]
  /** 连续计入失败次数（成功清零） */
  consecutiveFailures: number
  /** 连续计入成功次数（失败清零） */
  consecutiveSuccesses: number
  /** 本 buildId 是否已报过失败率事件 */
  reportedForBuildId: string | null
  /** 预期族备查计数 */
  excludedByFamily: Partial<Record<LinkExpectedFailureFamily, number>>
}

/** 积压探针态 */
export type SyncBacklogProbeState = {
  reportedForBuildId: string | null
}

/** chrome.storage.local 持久根 */
export type LinkFailureRatePersistedState = {
  links: Partial<Record<LinkFailureRateLinkName, LinkFailureRateLinkState>>
  backlog: SyncBacklogProbeState
}

export function createEmptyLinkState(): LinkFailureRateLinkState {
  return {
    samples: [],
    consecutiveFailures: 0,
    consecutiveSuccesses: 0,
    reportedForBuildId: null,
    excludedByFamily: {}
  }
}

export function createEmptyLinkFailureRateState(): LinkFailureRatePersistedState {
  return {
    links: {},
    backlog: { reportedForBuildId: null }
  }
}

/** 滚动窗容量 */
export const LINK_FAILURE_RATE_WINDOW_SIZE = 10

/** 失败数阈值 */
export const LINK_FAILURE_RATE_MIN_FAILURES = 3

/** 失败占比阈值 */
export const LINK_FAILURE_RATE_MIN_RATIO = 0.4

/** 连续失败阈值 */
export const LINK_FAILURE_RATE_CONSECUTIVE_FAILURES = 3

/** 恢复：连续成功次数后允许再报 */
export const LINK_FAILURE_RATE_RECOVERY_SUCCESSES = 2

/** 积压年龄阈值（分钟） */
export const SYNC_BACKLOG_AGE_MINUTES = 30
