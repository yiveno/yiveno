/**
 * 正式账号门禁：匿名 device token 显式 403（不得以 401 invalid_token 误拒）。
 */

/** 仅依赖 get/json，避免与各路由 Hono Env 泛型打架。 */
export function rejectIfAnonymous(c: {
  get: (key: 'deviceIsAnonymous') => boolean | undefined
  json: (body: { error: string }, status: 403) => Response
}): Response | null {
  if (c.get('deviceIsAnonymous') === true) {
    return c.json({ error: 'anonymous_not_allowed' }, 403)
  }
  return null
}
