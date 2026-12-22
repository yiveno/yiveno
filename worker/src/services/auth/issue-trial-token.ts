/**
 * 签发安装级试用令牌：installId 幂等；首次须 Turnstile；限频防刷。
 * 重装（新 installId）重置额度——接受，不做 IP 指纹。
 */

import type { Env } from '../../types/env'
import { verifyTurnstileToken, type TurnstileVerifyResult } from './turnstile-verify'
import {
  createTrialToken,
  getInstallTrialIndex,
  getTrialTokenRecord,
  isTrialTokenKvUnavailableError,
  putInstallTrialIndex,
  putTrialTokenRecord,
  resolveTrialEmbedLimit,
  resolveTrialHostedLimit,
  trialTokenLogSuffix,
  type TrialTokenRecord
} from './trial-token-kv'
import { info, warn } from '../../utils/logger'

/** installId 须为 UUID */
const INSTALL_ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

/** 同 IP 每日新签发上限（幂等重取不计入） */
export const TRIAL_ISSUE_IP_DAILY_LIMIT = 20

/** 同 installId 每日「新签发尝试」上限（含 Turnstile 失败后重试；幂等重取不计入） */
export const TRIAL_ISSUE_INSTALL_DAILY_LIMIT = 10

const RATE_IP_PREFIX = 'trial_issue_rl_ip:' as const
const RATE_INSTALL_PREFIX = 'trial_issue_rl_install:' as const

export type IssueTrialTokenInput = {
  installId: string | undefined | null
  turnstileToken: string | undefined | null
  ip: string | null
}

export type IssueTrialTokenOk = {
  ok: true
  trialToken: string
  installId: string
  createdAt: string
  reused: boolean
  hostedLimit: number
  embedLimit: number
  hostedUsed: number
  embedUsed: number
}

export type IssueTrialTokenErr = {
  ok: false
  status: 400 | 429 | 503
  error:
    | 'invalid_install_id' // installId 非 UUID
    | 'captcha_required' // 缺 Turnstile token
    | 'captcha_failed' // Turnstile 校验失败
    | 'captcha_not_configured' // 缺 secret
    | 'rate_limited' // 签发限频
    | 'kv_unavailable' // 无 AI_USAGE_KV
    | 'kv_put_failed' // 写 KV 失败
    | 'auth_unavailable' // KV 读瞬断；禁止覆盖 install_trial 归零重签
}

export type IssueTrialTokenResult = IssueTrialTokenOk | IssueTrialTokenErr

export type IssueTrialTokenDeps = {
  now?: () => number
  verifyTurnstile?: (
    env: Env,
    token: string | undefined | null,
    opts?: { remoteIp?: string }
  ) => Promise<TurnstileVerifyResult>
  createToken?: () => string
}

function utcDayBucket(date: Date): string {
  const y = date.getUTCFullYear()
  const m = String(date.getUTCMonth() + 1).padStart(2, '0')
  const d = String(date.getUTCDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

async function sha256Hex(input: string): Promise<string> {
  const data = new TextEncoder().encode(input)
  const digest = await crypto.subtle.digest('SHA-256', data)
  return [...new Uint8Array(digest)].map(b => b.toString(16).padStart(2, '0')).join('')
}

async function readCounter(kv: KVNamespace, key: string): Promise<number> {
  const raw = await kv.get(key)
  return Number.parseInt(raw ?? '0', 10) || 0
}

async function incrementCounter(kv: KVNamespace, key: string, ttlSeconds: number): Promise<void> {
  const next = (await readCounter(kv, key)) + 1
  await kv.put(key, String(next), { expirationTtl: ttlSeconds })
}

function normalizeInstallId(raw: string | undefined | null): string | null {
  const trimmed = typeof raw === 'string' ? raw.trim() : ''
  if (!INSTALL_ID_RE.test(trimmed)) return null
  return trimmed.toLowerCase()
}

function toOkFromRecord(
  env: Env,
  token: string,
  record: TrialTokenRecord,
  reused: boolean
): IssueTrialTokenOk {
  return {
    ok: true,
    trialToken: token,
    installId: record.installId,
    createdAt: record.createdAt,
    reused,
    hostedLimit: resolveTrialHostedLimit(env),
    embedLimit: resolveTrialEmbedLimit(env),
    hostedUsed: record.hostedUsed,
    embedUsed: record.embedUsed
  }
}

/**
 * 签发或幂等重取试用令牌。
 * - 同 installId 已有有效令牌 → 直接返回（不验 Turnstile、不计限频）
 * - 首次签发 → Turnstile fail-closed + IP/install 日限频
 */
export async function issueTrialToken(
  env: Env,
  input: IssueTrialTokenInput,
  deps: IssueTrialTokenDeps = {}
): Promise<IssueTrialTokenResult> {
  const installId = normalizeInstallId(input.installId)
  if (!installId) {
    return { ok: false, status: 400, error: 'invalid_install_id' }
  }

  const kv = env.AI_USAGE_KV
  if (!kv) {
    return { ok: false, status: 503, error: 'kv_unavailable' }
  }

  let existingIndex: Awaited<ReturnType<typeof getInstallTrialIndex>>
  try {
    existingIndex = await getInstallTrialIndex(env, installId)
  } catch (err) {
    if (isTrialTokenKvUnavailableError(err)) {
      warn('[TrialAuth] 读 install_trial 失败，拒绝重签归零', { installId })
      return { ok: false, status: 503, error: 'auth_unavailable' }
    }
    throw err
  }
  if (existingIndex?.trialToken) {
    let existing: TrialTokenRecord | null
    try {
      existing = await getTrialTokenRecord(env, existingIndex.trialToken)
    } catch (err) {
      if (isTrialTokenKvUnavailableError(err)) {
        warn('[TrialAuth] 读 trialtok 失败，拒绝重签归零', {
          installId,
          tokenSuffix: trialTokenLogSuffix(existingIndex.trialToken)
        })
        return { ok: false, status: 503, error: 'auth_unavailable' }
      }
      throw err
    }
    if (existing && !existing.revokedAt) {
      info('[TrialAuth] 幂等重取试用令牌', {
        installId,
        tokenSuffix: trialTokenLogSuffix(existingIndex.trialToken)
      })
      return toOkFromRecord(env, existingIndex.trialToken, existing, true)
    }
  }

  const verify = deps.verifyTurnstile ?? ((e, token, opts) => verifyTurnstileToken(e, token, opts))
  const captcha = await verify(env, input.turnstileToken, {
    ...(input.ip ? { remoteIp: input.ip } : {})
  })
  if (!captcha.ok) {
    if (captcha.reason === 'missing_secret') {
      return { ok: false, status: 503, error: 'captcha_not_configured' }
    }
    if (captcha.reason === 'missing_token') {
      return { ok: false, status: 400, error: 'captcha_required' }
    }
    return { ok: false, status: 400, error: 'captcha_failed' }
  }

  const now = deps.now?.() ?? Date.now()
  const day = utcDayBucket(new Date(now))

  const installCount = await readCounter(kv, `${RATE_INSTALL_PREFIX}${installId}:${day}`)
  if (installCount >= TRIAL_ISSUE_INSTALL_DAILY_LIMIT) {
    warn('[TrialAuth] 签发限频（install）', { installId })
    return { ok: false, status: 429, error: 'rate_limited' }
  }

  const ip = input.ip?.trim() || null
  if (ip) {
    const ipHash = await sha256Hex(ip)
    const ipCount = await readCounter(kv, `${RATE_IP_PREFIX}${ipHash}:${day}`)
    if (ipCount >= TRIAL_ISSUE_IP_DAILY_LIMIT) {
      warn('[TrialAuth] 签发限频（ip）', { installId })
      return { ok: false, status: 429, error: 'rate_limited' }
    }
  } else {
    warn('[TrialAuth] 签发缺 CF-Connecting-IP，跳过 IP 限流维', { installId })
  }

  const token = (deps.createToken ?? createTrialToken)()
  const createdAt = new Date(now).toISOString()
  const record: TrialTokenRecord = {
    installId,
    createdAt,
    hostedUsed: 0,
    embedUsed: 0
  }

  const putTok = await putTrialTokenRecord(env, token, record)
  if (!putTok.ok) {
    return { ok: false, status: 503, error: putTok.error }
  }
  const putIdx = await putInstallTrialIndex(env, installId, { trialToken: token, createdAt })
  if (!putIdx.ok) {
    return { ok: false, status: 503, error: putIdx.error }
  }

  // 日桶 TTL ≈ 2d
  await incrementCounter(kv, `${RATE_INSTALL_PREFIX}${installId}:${day}`, 2 * 24 * 60 * 60)
  if (ip) {
    const ipHash = await sha256Hex(ip)
    await incrementCounter(kv, `${RATE_IP_PREFIX}${ipHash}:${day}`, 2 * 24 * 60 * 60)
  }

  info('[TrialAuth] 已签发试用令牌', {
    installId,
    tokenSuffix: trialTokenLogSuffix(token)
  })

  return toOkFromRecord(env, token, record, false)
}
