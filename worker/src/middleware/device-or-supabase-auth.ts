/**
 * 双栈鉴权：`ydt_` → device；其它 Bearer → supabase JWT。
 * 用于扩展与官网共用的端点（如 portal-session）。
 * 试用令牌 `ytt_` 诚实 403（不得冒充 device / JWT）。
 */

import type { Context, MiddlewareHandler, Next } from 'hono'
import type { Env } from '../types/env'
import { DEVICE_TOKEN_PREFIX } from '../services/auth/device-token-kv'
import { TRIAL_TOKEN_PREFIX } from '../services/auth/trial-token-kv'
import { deviceAuth } from './device-auth'
import { supabaseAuth } from './supabase-auth'
import { WORKER_ERROR_CODES } from '@yiveno/types'

interface DualAuthEnv {
  Bindings: Env
  Variables: {
    deviceUserId?: string
    deviceId?: string
    supabaseUserId: string
    supabaseAccessToken: string
    supabaseUserEmail: string | null
  }
}

/**
 * Bearer 前缀分流：device / supabase；试用令牌拒绝。
 */
export function deviceOrSupabaseAuth(): MiddlewareHandler<DualAuthEnv> {
  const device = deviceAuth()
  const supabase = supabaseAuth()

  return async (c, next) => {
    const authHeader = c.req.header('authorization')
    if (!authHeader?.startsWith('Bearer ')) {
      return c.json({ error: 'missing_authorization' }, 401)
    }
    const token = authHeader.slice('Bearer '.length).trim()
    if (!token) {
      return c.json({ error: 'missing_authorization' }, 401)
    }

    if (token.startsWith(TRIAL_TOKEN_PREFIX)) {
      return c.json({ error: WORKER_ERROR_CODES.TRIAL_TOKEN_NOT_ALLOWED }, 403)
    }

    const asAny = c as Context

    if (token.startsWith(DEVICE_TOKEN_PREFIX)) {
      return device(asAny, next as Next)
    }

    return supabase(asAny, next as Next)
  }
}
