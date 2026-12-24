import { WORKER_ERROR_CODES } from '@yiveno/types'
/**
 * 正式账号门禁（C2）：
 * - 试用令牌越权（trialAuth 误挂到本中间件链）→ 403 trial_token_not_allowed
 * 残留匿名 device 已由 deviceAuth 按遗留 `isAnonymousAtIssue` 拒绝；本层不再读匿名字段。
 */

/** 仅依赖 get/json，避免与各路由 Hono Env 泛型打架。 */
export function rejectIfAnonymous(c: {
  get: (key: 'authKind') => string | undefined
  json: (body: { error: string }, status: 403) => Response
}): Response | null {
  const authKind = c.get('authKind')
  if (authKind === 'trial') {
    return c.json({ error: WORKER_ERROR_CODES.TRIAL_TOKEN_NOT_ALLOWED }, 403)
  }
  return null
}
