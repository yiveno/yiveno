/**
 * 称呼拉取：遇 session_generation_invalidated 且仍具备登录资格时有界自动重试至多 1 次。
 * 防代际连跳请求风暴；退登 / 卸载后不重试。
 */

import type { GetPreferredNameResponse } from '@/core/messaging/account-sync-messages'
import { fetchPreferredName } from '@/infrastructure/messaging/background-client'
import { logger } from '@/infrastructure/logging/logger'

/** 是否为代际失效错误。 */
export function isSessionGenerationInvalidatedError(
  response: GetPreferredNameResponse | null | undefined
): boolean {
  return response?.ok === false && response.error === 'session_generation_invalidated'
}

/**
 * GET_PREFERRED_NAME；invalidated 且 isStillEligible 仍真时再拉一次，不再连跳。
 */
export async function fetchPreferredNameWithGenerationRetry(input: {
  /** 仍可拉称呼：已登录、scope≠signed_out、组件未卸载 */
  isStillEligible: () => boolean | Promise<boolean>
}): Promise<GetPreferredNameResponse> {
  const first = await fetchPreferredName()
  if (!isSessionGenerationInvalidatedError(first)) {
    return first
  }
  if (!(await input.isStillEligible())) {
    return first
  }
  logger.info('Account', '称呼拉取代际失效，有界重试 1 次')
  const second = await fetchPreferredName()
  return second
}
