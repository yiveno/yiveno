/**
 * 双栈鉴权：`ytt_` → trial；`ydt_` → device。
 * 仅挂在允许试用令牌的 AI 端点（hosted / embed / quota）。
 * 批 D：不再接受 Supabase JWT。
 */

import type { Context, MiddlewareHandler, Next } from 'hono'
import type { Env } from '../types/env'
import { DEVICE_TOKEN_PREFIX } from '../services/auth/device-token-kv'
import { TRIAL_TOKEN_PREFIX } from '../services/auth/trial-token-kv'
import { deviceAuth } from './device-auth'
import { trialAuth } from './trial-auth'

interface DualAuthEnv {
  Bindings: Env
  Variables: {
    deviceUserId?: string
    deviceId?: string
    supabaseUserId: string
    supabaseAccessToken: string
    supabaseUserEmail: string | null
    trialToken?: string
    trialInstallId?: string
    isTrialToken?: boolean
  }
}

/**
 * Bearer 前缀分流：试用 / 设备；其它形态 401。
 */
export function deviceAuthOrTrialAuth(): MiddlewareHandler<DualAuthEnv> {
  const trial = trialAuth()
  const device = deviceAuth()

  return async (c, next) => {
    const authHeader = c.req.header('authorization')
    if (!authHeader?.startsWith('Bearer ')) {
      return c.json({ error: 'missing_authorization' }, 401)
    }
    const token = authHeader.slice('Bearer '.length).trim()
    if (!token) {
      return c.json({ error: 'missing_authorization' }, 401)
    }

    const asAny = c as Context

    if (token.startsWith(TRIAL_TOKEN_PREFIX)) {
      return trial(asAny, next as Next)
    }
    if (token.startsWith(DEVICE_TOKEN_PREFIX)) {
      c.set('isTrialToken', false)
      return device(asAny, next as Next)
    }

    return c.json({ error: 'invalid_token', reason: 'unsupported_bearer' }, 401)
  }
}
