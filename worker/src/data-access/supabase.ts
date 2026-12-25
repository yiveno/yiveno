/**
 * Supabase 客户端工具（后端使用）
 *
 * 职责：
 * - 创建 Supabase 管理客户端（使用 service_role key）
 * - 提供订阅和支付记录的 CRUD 操作
 * - 处理 Supabase 错误
 */

import { createClient } from '@supabase/supabase-js'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Env } from '../types/env'
import type { Subscription, PaymentRecord } from '@yiveno/types'
import { warn, error as logErrorMessage, toLogError } from '../utils/logger'

// Re-export types for use in other files
export type { Subscription, PaymentRecord }

/**
 * Supabase 查询/写入基础设施失败（与「业务无行」区分）。
 * 上层须上抛为可重试失败，禁止折成 null/false/unknown_user/duplicate。
 */
export class SupabaseDataAccessError extends Error {
  readonly code = 'supabase_unavailable' as const
  constructor(detail?: string) {
    super(detail ? `supabase_unavailable:${detail}` : 'supabase_unavailable')
    this.name = 'SupabaseDataAccessError'
  }
}

export function isSupabaseDataAccessError(error: unknown): error is SupabaseDataAccessError {
  return error instanceof SupabaseDataAccessError
}

/** Postgrest 错误是否为唯一约束冲突（幂等重复）。 */
function isUniqueViolation(error: { code?: string } | null | undefined): boolean {
  return error?.code === '23505'
}

/** Postgrest 外键冲突（如 payment 引用尚未存在的 subscription）。 */
function isFkViolation(error: { code?: string } | null | undefined): boolean {
  return error?.code === '23503'
}

function throwQueryError(context: string, error: unknown): never {
  logErrorMessage(`[Supabase] ${context}`, { detail: toLogError(error) })
  const code =
    typeof error === 'object' && error !== null && 'code' in error
      ? String((error as { code?: unknown }).code ?? '')
      : ''
  throw new SupabaseDataAccessError(code || context)
}

/**
 * 创建 Supabase 管理客户端
 *
 * @param {Env} env - Cloudflare Worker 环境对象
 * @returns {SupabaseClient | null} Supabase 客户端实例，如果配置缺失返回 null
 */
export function createSupabaseClient(env: Env): SupabaseClient | null {
  const supabaseUrl = env.SUPABASE_URL
  const supabaseServiceKey = env.SUPABASE_SERVICE_ROLE_KEY

  if (!supabaseUrl || !supabaseServiceKey) {
    warn('[Supabase] 配置缺失，无法创建客户端', {
      hasUrl: Boolean(supabaseUrl),
      hasServiceKey: Boolean(supabaseServiceKey)
    })
    return null
  }

  return createClient(supabaseUrl, supabaseServiceKey, {
    auth: {
      autoRefreshToken: false,
      persistSession: false
    }
  })
}

/**
 * 检查 Supabase 是否已配置
 *
 * @param {Env} env - Cloudflare Worker 环境对象
 * @returns {boolean} 如果配置完整返回 true
 */
export function hasSupabase(env: Env): boolean {
  const hasUrl = Boolean(env.SUPABASE_URL)
  const hasServiceKey = Boolean(env.SUPABASE_SERVICE_ROLE_KEY)

  if (!hasUrl || !hasServiceKey) {
    warn('[Supabase] 配置缺失', { hasUrl, hasServiceKey })
  }

  return hasUrl && hasServiceKey
}

/**
 * 当前 env 的 Supabase 项目是否存在该用户（查 profiles；与 auth.users 同步创建）。
 * 用于 webhook 投影跨环境防护：dev 用户 UUID 不得写入 prod 投影。
 */
export async function userExistsInProject(env: Env, userId: string): Promise<boolean> {
  if (!hasSupabase(env)) return false
  const supabase = createSupabaseClient(env)
  if (!supabase) return false
  const id = userId.trim()
  if (!id) return false

  try {
    const { data, error } = await supabase.from('profiles').select('id').eq('id', id).maybeSingle()
    if (error) {
      throwQueryError('查 profiles 存在性失败', error)
    }
    return Boolean(data?.id)
  } catch (err) {
    if (isSupabaseDataAccessError(err)) throw err
    throwQueryError('查 profiles 存在性异常', err)
  }
}

/**
 * 获取用户当前订阅状态
 *
 * @param {Env} env - Cloudflare Worker 环境对象
 * @param {string} userId - 用户 ID (Supabase UUID)
 * @returns {Promise<Subscription | null>} 订阅记录或 null
 */
export async function getUserSubscription(env: Env, userId: string): Promise<Subscription | null> {
  if (!hasSupabase(env)) {
    warn('[Supabase] 未配置，订阅查询失败（禁止折 Free）', {
      hasUrl: Boolean(env.SUPABASE_URL),
      hasServiceKey: Boolean(env.SUPABASE_SERVICE_ROLE_KEY)
    })
    throw new SupabaseDataAccessError('not_configured')
  }

  const supabase = createSupabaseClient(env)
  if (!supabase) {
    throw new SupabaseDataAccessError('client_unavailable')
  }

  try {
    const { data, error } = await supabase
      .from('subscriptions')
      .select('*')
      .eq('user_id', userId)
      .eq('status', 'active')
      .gt('current_period_end', new Date().toISOString())
      .order('current_period_end', { ascending: false })
      .limit(1)
      .maybeSingle<Subscription>()

    if (error) {
      throwQueryError('查询订阅失败', error)
    }

    return data
  } catch (err) {
    if (isSupabaseDataAccessError(err)) throw err
    throwQueryError('查询订阅异常', err)
  }
}

/**
 * 插入或更新订阅记录
 *
 * @param {Env} env - Cloudflare Worker 环境对象
 * @param {Partial<Subscription>} subscription - 订阅对象
 * @returns {Promise<Subscription>} 更新后的订阅记录
 */
export async function upsertSubscription(
  env: Env,
  subscription: Partial<Subscription>
): Promise<Subscription> {
  if (!hasSupabase(env)) {
    warn('[Supabase] 未配置，跳过插入订阅')
    return subscription as Subscription
  }

  const supabase = createSupabaseClient(env)
  if (!supabase) return subscription as Subscription

  try {
    const { data: existing } = await supabase
      .from('subscriptions')
      .select('id')
      .eq('provider_subscription_id', subscription.provider_subscription_id!)
      .maybeSingle()

    const subscriptionData = {
      user_id: subscription.user_id,
      provider_subscription_id: subscription.provider_subscription_id,
      provider_transaction_id: subscription.provider_transaction_id || null,
      provider_price_id: subscription.provider_price_id || null,
      provider_customer_id: subscription.provider_customer_id || null,
      status: subscription.status,
      tier: subscription.tier,
      current_period_start: subscription.current_period_start,
      current_period_end: subscription.current_period_end,
      cancel_at_period_end: subscription.cancel_at_period_end || false,
      cancelled_at: subscription.cancelled_at || null,
      source: subscription.source ?? 'dodo_webhook',
      last_verified_at: subscription.last_verified_at ?? null,
      verification_status: subscription.verification_status ?? 'unverified',
      provider_status: subscription.provider_status ?? null
    }

    let result: Subscription | null = null
    if (existing?.id) {
      const { data, error } = await supabase
        .from('subscriptions')
        .update(subscriptionData)
        .eq('id', existing.id)
        .select()
        .single<Subscription>()

      if (error) {
        logErrorMessage('[Supabase] 更新订阅失败', { detail: toLogError(error) })
        throw error
      }
      result = data
    } else {
      const { data, error } = await supabase
        .from('subscriptions')
        .insert(subscriptionData)
        .select()
        .single<Subscription>()

      if (error) {
        // 竞态：select 时空窗他路已插入 → 唯一约束冲突改走更新，禁止抛死
        if (isUniqueViolation(error as { code?: string })) {
          const { data: raced, error: racedLookupErr } = await supabase
            .from('subscriptions')
            .select('id')
            .eq('provider_subscription_id', subscription.provider_subscription_id!)
            .maybeSingle()
          if (racedLookupErr || !raced?.id) {
            logErrorMessage('[Supabase] 插入订阅 23505 后查找失败', {
              detail: toLogError(racedLookupErr ?? error)
            })
            throw racedLookupErr ?? error
          }
          const { data: updated, error: updateErr } = await supabase
            .from('subscriptions')
            .update(subscriptionData)
            .eq('id', raced.id)
            .select()
            .single<Subscription>()
          if (updateErr) {
            logErrorMessage('[Supabase] 23505 后更新订阅失败', { detail: toLogError(updateErr) })
            throw updateErr
          }
          result = updated
        } else {
          logErrorMessage('[Supabase] 插入订阅失败', { detail: toLogError(error) })
          throw error
        }
      } else {
        result = data
      }
    }

    if (!result) {
      throw new Error('Upsert operation failed to return a result.')
    }
    return result
  } catch (err) {
    logErrorMessage('[Supabase] 插入订阅异常', { detail: toLogError(err) })
    throw err
  }
}

/**
 * 插入支付记录
 *
 * @param {Env} env - Cloudflare Worker 环境对象
 * @param {PaymentRecord} payment - 支付对象
 * @returns {Promise<PaymentRecord>} 插入的支付记录
 */
export async function insertPaymentRecord(
  env: Env,
  payment: PaymentRecord
): Promise<PaymentRecord> {
  if (!hasSupabase(env)) {
    warn('[Supabase] 未配置，跳过插入支付记录')
    return payment
  }

  const supabase = createSupabaseClient(env)
  if (!supabase) return payment

  try {
    const paymentData: Omit<PaymentRecord, 'id'> & { id?: string } = {
      user_id: payment.user_id,
      provider_subscription_id: payment.provider_subscription_id || null,
      provider_transaction_id: payment.provider_transaction_id,
      provider_payment_id: payment.provider_payment_id || null,
      amount: payment.amount,
      currency: payment.currency || 'USD',
      status: payment.status,
      payment_method: payment.payment_method || null,
      event_type: payment.event_type,
      metadata: payment.metadata || null
    }

    const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
    if (payment.id && uuidRegex.test(payment.id)) {
      paymentData.id = payment.id
    }

    const insertOnce = async (
      payload: typeof paymentData
    ): Promise<{
      data: PaymentRecord | null
      error: { code?: string; message?: string } | null
    }> => {
      const { data, error } = await supabase
        .from('payment_records')
        .insert(payload)
        .select()
        .single<PaymentRecord>()
      return { data, error: error as { code?: string; message?: string } | null }
    }

    let { data, error } = await insertOnce(paymentData)

    if (error) {
      if (isUniqueViolation(error)) {
        return payment
      }
      // 首单 payment.failed 常早于 subscription 行：FK 23503 → 去掉 subscription_id 重试
      if (
        isFkViolation(error) &&
        payment.status === 'failed' &&
        paymentData.provider_subscription_id
      ) {
        warn('[Supabase] payment.failed 撞 FK 23503，去掉 subscription_id 重试', {
          providerTransactionId: paymentData.provider_transaction_id,
          providerSubscriptionId: paymentData.provider_subscription_id
        })
        paymentData.provider_subscription_id = null
        ;({ data, error } = await insertOnce(paymentData))
        if (error) {
          if (isUniqueViolation(error)) {
            return { ...payment, provider_subscription_id: null }
          }
          logErrorMessage('[Supabase] 插入支付记录失败（FK 重试后）', { detail: toLogError(error) })
          throw error
        }
      } else {
        logErrorMessage('[Supabase] 插入支付记录失败', { detail: toLogError(error) })
        throw error
      }
    }

    if (!data) {
      throw new Error('Insert operation failed to return a result.')
    }
    return data
  } catch (err) {
    logErrorMessage('[Supabase] 插入支付记录异常', { detail: toLogError(err) })
    throw err
  }
}

export type BillingEventInsert = {
  provider?: 'dodo'
  provider_event_id: string
  event_type?: string | null
  occurred_at?: string | null
  user_id?: string | null
  result: 'applied' | 'ignored' | 'rejected' | 'error'
  skip_reason?: string | null
  payload_hash?: string | null
}

/**
 * 写入计费入站事件账。true=首次写入；false=唯一约束重复（23505）。
 * 其它 DB 错误抛 SupabaseDataAccessError（禁止折成 duplicate）。
 */
export async function insertBillingEvent(env: Env, event: BillingEventInsert): Promise<boolean> {
  if (!hasSupabase(env)) return false
  const supabase = createSupabaseClient(env)
  if (!supabase) return false

  try {
    const { error } = await supabase.from('billing_events').insert({
      provider: event.provider ?? 'dodo',
      provider_event_id: event.provider_event_id,
      event_type: event.event_type ?? null,
      occurred_at: event.occurred_at ?? null,
      user_id: event.user_id ?? null,
      result: event.result,
      skip_reason: event.skip_reason ?? null,
      payload_hash: event.payload_hash ?? null
    })

    if (error) {
      if (isUniqueViolation(error as { code?: string })) {
        return false
      }
      throwQueryError('写入 billing_events 失败', error)
    }
    return true
  } catch (err) {
    if (isSupabaseDataAccessError(err)) throw err
    throwQueryError('写入 billing_events 异常', err)
  }
}

/** 处理失败时删除占位，便于 Provider 重试。DB 错误上抛，禁止吞掉导致假幂等。 */
export async function deleteBillingEvent(env: Env, providerEventId: string): Promise<void> {
  if (!hasSupabase(env)) return
  const supabase = createSupabaseClient(env)
  if (!supabase) return
  try {
    const { error } = await supabase
      .from('billing_events')
      .delete()
      .eq('provider', 'dodo')
      .eq('provider_event_id', providerEventId)
    if (error) {
      throwQueryError('删除 billing_events 失败', error)
    }
  } catch (err) {
    if (isSupabaseDataAccessError(err)) throw err
    throwQueryError('删除 billing_events 异常', err)
  }
}

/** 占位 claim 后回写真实 outcome（拒绝 / 忽略 / 补 user_id），避免「假 applied」。 */
export async function updateBillingEventResult(
  env: Env,
  providerEventId: string,
  patch: {
    result: 'applied' | 'ignored' | 'rejected' | 'error'
    skip_reason?: string | null
    user_id?: string | null
  }
): Promise<void> {
  if (!hasSupabase(env)) return
  const supabase = createSupabaseClient(env)
  if (!supabase) return
  const { error } = await supabase
    .from('billing_events')
    .update({
      result: patch.result,
      skip_reason: patch.skip_reason ?? null,
      ...(patch.user_id !== undefined ? { user_id: patch.user_id } : {})
    })
    .eq('provider', 'dodo')
    .eq('provider_event_id', providerEventId)
  if (error) {
    logErrorMessage('[Supabase] 更新 billing_events 失败', { detail: toLogError(error) })
  }
}

export async function getSubscriptionByProviderId(
  env: Env,
  providerSubscriptionId: string
): Promise<Subscription | null> {
  if (!hasSupabase(env)) return null
  const supabase = createSupabaseClient(env)
  if (!supabase) return null
  try {
    const { data, error } = await supabase
      .from('subscriptions')
      .select('*')
      .eq('provider_subscription_id', providerSubscriptionId)
      .maybeSingle<Subscription>()
    if (error) {
      throwQueryError('按 provider id 查订阅失败', error)
    }
    return data
  } catch (err) {
    if (isSupabaseDataAccessError(err)) throw err
    throwQueryError('按 provider id 查订阅异常', err)
  }
}

/**
 * 按 Dodo payment_id（写入时的 provider_transaction_id）查最近一条支付记录。
 * 用于 refund webhook：官方 Refund payload 常无 subscription_id / yiveno_user_id。
 */
export async function getPaymentRecordByProviderTransactionId(
  env: Env,
  providerTransactionId: string
): Promise<PaymentRecord | null> {
  if (!hasSupabase(env)) return null
  const supabase = createSupabaseClient(env)
  if (!supabase) return null
  const id = providerTransactionId.trim()
  if (!id) return null

  try {
    const { data, error } = await supabase
      .from('payment_records')
      .select('*')
      .eq('provider_transaction_id', id)
      .is('deleted_at', null)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle<PaymentRecord>()

    if (error) {
      throwQueryError('按 payment_id 查支付记录失败', error)
    }
    return data
  } catch (err) {
    if (isSupabaseDataAccessError(err)) throw err
    throwQueryError('按 payment_id 查支付记录异常', err)
  }
}

/**
 * 取用户最新一条订阅行（不限 status；供对账）
 */
export async function getLatestUserSubscriptionRow(
  env: Env,
  userId: string
): Promise<Subscription | null> {
  if (!hasSupabase(env)) return null
  const supabase = createSupabaseClient(env)
  if (!supabase) return null

  try {
    const { data, error } = await supabase
      .from('subscriptions')
      .select('*')
      .eq('user_id', userId)
      .order('updated_at', { ascending: false })
      .limit(1)
      .maybeSingle<Subscription>()

    if (error) {
      throwQueryError('查询最新订阅行失败', error)
    }
    return data
  } catch (err) {
    if (isSupabaseDataAccessError(err)) throw err
    throwQueryError('查询最新订阅行异常', err)
  }
}

/**
 * 列出需对账的 active 订阅（last_verified_at 为空或早于阈值）
 */
export async function listSubscriptionsNeedingVerify(
  env: Env,
  olderThanIso: string,
  limit = 50
): Promise<Subscription[]> {
  if (!hasSupabase(env)) return []
  const supabase = createSupabaseClient(env)
  if (!supabase) return []

  try {
    const { data, error } = await supabase
      .from('subscriptions')
      .select('*')
      .eq('status', 'active')
      .gt('current_period_end', new Date().toISOString())
      .or(`last_verified_at.is.null,last_verified_at.lt."${olderThanIso}"`)
      .order('last_verified_at', { ascending: true, nullsFirst: true })
      .limit(limit)

    if (error) {
      throwQueryError('列出待对账订阅失败', error)
    }
    return (data || []) as Subscription[]
  } catch (err) {
    if (isSupabaseDataAccessError(err)) throw err
    throwQueryError('列出待对账订阅异常', err)
  }
}
