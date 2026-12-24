/**
 * 试用令牌鉴权：Bearer `ytt_` → KV trialtok；无 userId。
 * 仅挂在 hosted / embed / quota；其它路由须显式拒绝试用令牌。
 */

import type { MiddlewareHandler } from 'hono'
import type { Env } from '../types/env'
import {
  getTrialTokenRecord,
  isTrialTokenFormat,
  isTrialTokenKvUnavailableError,
  trialTokenLogSuffix,
  type TrialTokenRecord
} from '../services/auth/trial-token-kv'
import { info, warn } from '../utils/logger'
import {
  AUTH_KV_TIMEOUT_MS,
  isTimeoutAbortError,
  raceWithTimeout
} from '../utils/race-with-timeout'
import { WORKER_ERROR_CODES } from '@yiveno/types'

interface TrialAuthEnv {
  Bindings: Env
  Variables: {
    /** 试用令牌完整串（commit 配额用；勿打日志全文） */
    trialToken: string
    trialInstallId: string
    trialRecord: TrialTokenRecord
    /** 标记：当前请求为试用令牌 */
    isTrialToken: boolean
    /** 与双栈路由兼容：无 userId，置空串 */
    supabaseUserId: string
    supabaseAccessToken: string
    supabaseUserEmail: string | null
  }
}

/**
 * 解析 Bearer 试用令牌；命中后设置 trial* 变量。
 */
export function trialAuth(): MiddlewareHandler<TrialAuthEnv> {
  return async (c, next) => {
    const authHeader = c.req.header('authorization')
    if (!authHeader?.startsWith('Bearer ')) {
      // tokenKind 标明试用面：客户端禁「重新登录」文案
      return c.json({ error: 'missing_authorization', tokenKind: 'trial' }, 401)
    }
    const token = authHeader.slice('Bearer '.length).trim()
    if (!token || !isTrialTokenFormat(token)) {
      return c.json(
        { error: WORKER_ERROR_CODES.INVALID_TOKEN, reason: 'malformed', tokenKind: 'trial' },
        401
      )
    }

    if (!c.env.AI_USAGE_KV) {
      return c.json({ error: 'kv_not_configured' }, 503)
    }

    let record: TrialTokenRecord | null
    try {
      record = await raceWithTimeout(getTrialTokenRecord(c.env, token), AUTH_KV_TIMEOUT_MS)
    } catch (err) {
      if (isTrialTokenKvUnavailableError(err) || isTimeoutAbortError(err)) {
        warn('[TrialAuth] KV 读失败/超时，鉴权暂不可用', {
          tokenSuffix: trialTokenLogSuffix(token),
          ...(isTimeoutAbortError(err) ? { timedOut: true } : {})
        })
        return c.json({ error: WORKER_ERROR_CODES.AUTH_UNAVAILABLE }, 503)
      }
      throw err
    }
    if (!record) {
      warn('[TrialAuth] token 不存在', { tokenSuffix: trialTokenLogSuffix(token) })
      return c.json(
        { error: WORKER_ERROR_CODES.INVALID_TOKEN, reason: 'unknown', tokenKind: 'trial' },
        401
      )
    }
    if (record.revokedAt) {
      warn('[TrialAuth] token 已撤销', { tokenSuffix: trialTokenLogSuffix(token) })
      return c.json(
        { error: WORKER_ERROR_CODES.INVALID_TOKEN, reason: 'revoked', tokenKind: 'trial' },
        401
      )
    }

    info('[TrialAuth] 鉴权通过', {
      installId: record.installId,
      tokenSuffix: trialTokenLogSuffix(token),
      hostedUsed: record.hostedUsed,
      embedUsed: record.embedUsed
    })

    c.set('trialToken', token)
    c.set('trialInstallId', record.installId)
    c.set('trialRecord', record)
    c.set('isTrialToken', true)
    c.set('supabaseUserId', '')
    c.set('supabaseAccessToken', '')
    c.set('supabaseUserEmail', null)
    return await next()
  }
}
