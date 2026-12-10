/**
 * 正式账号门禁：匿名 device token 显式 403（不得以 401 invalid_token 误拒）。
 */

import type { Context } from 'hono'

/** 匿名设备会话不得调用需正式账号的端点。 */
export function rejectIfAnonymous(
  c: Context<{
    Variables: {
      deviceIsAnonymous?: boolean
    }
  }>
): Response | null {
  if (c.get('deviceIsAnonymous') === true) {
    return c.json({ error: 'anonymous_not_allowed' }, 403)
  }
  return null
}
