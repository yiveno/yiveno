/**
 * 账号称呼（profiles.preferred_name）读写。
 * 与 OAuth displayName / profiles.name 解耦；空串=无称呼。
 */

import { createSupabaseClient, hasSupabase } from './supabase'
import type { Env } from '../types/env'
import { error as logErrorMessage } from '../utils/logger'

/** 与扩展 `PREFERRED_NAME_MAX_LENGTH` 对齐。 */
export const PREFERRED_NAME_MAX_LENGTH = 20

/** 归一化：trim；纯空白 → 空；超长截断。 */
export function normalizePreferredName(raw: unknown): string {
  if (typeof raw !== 'string') {
    return ''
  }
  const trimmed = raw.trim()
  if (!trimmed) {
    return ''
  }
  return trimmed.length > PREFERRED_NAME_MAX_LENGTH
    ? trimmed.slice(0, PREFERRED_NAME_MAX_LENGTH)
    : trimmed
}

function toLogError(err: unknown): string {
  if (err instanceof Error) return err.message
  return String(err)
}

/**
 * 读取称呼。无行 / NULL / 空白 → 空串。
 */
export async function getPreferredNameForUser(
  env: Env,
  userId: string
): Promise<{ ok: true; preferredName: string } | { ok: false; error: string }> {
  if (!hasSupabase(env)) {
    return { ok: false, error: 'supabase_unavailable' }
  }
  const supabase = createSupabaseClient(env)
  if (!supabase) {
    return { ok: false, error: 'supabase_unavailable' }
  }
  const id = userId.trim()
  if (!id) {
    return { ok: false, error: 'missing_user_id' }
  }
  try {
    const { data, error } = await supabase
      .from('profiles')
      .select('preferred_name')
      .eq('id', id)
      .maybeSingle()
    if (error) {
      logErrorMessage('[Profile] 读 preferred_name 失败', {
        detail: toLogError(error),
        userId: id
      })
      return { ok: false, error: 'profile_read_failed' }
    }
    return {
      ok: true,
      preferredName: normalizePreferredName(data?.preferred_name ?? '')
    }
  } catch (err) {
    logErrorMessage('[Profile] 读 preferred_name 异常', {
      detail: toLogError(err),
      userId: id
    })
    return { ok: false, error: 'profile_read_failed' }
  }
}

/**
 * 写入称呼（空串清空）。无 profiles 行时 upsert 最小行。
 */
export async function setPreferredNameForUser(
  env: Env,
  userId: string,
  rawPreferredName: unknown
): Promise<{ ok: true; preferredName: string } | { ok: false; error: string }> {
  if (!hasSupabase(env)) {
    return { ok: false, error: 'supabase_unavailable' }
  }
  const supabase = createSupabaseClient(env)
  if (!supabase) {
    return { ok: false, error: 'supabase_unavailable' }
  }
  const id = userId.trim()
  if (!id) {
    return { ok: false, error: 'missing_user_id' }
  }
  const preferredName = normalizePreferredName(rawPreferredName)
  try {
    const { data: existing, error: readError } = await supabase
      .from('profiles')
      .select('id')
      .eq('id', id)
      .maybeSingle()
    if (readError) {
      logErrorMessage('[Profile] 写前读 profiles 失败', {
        detail: toLogError(readError),
        userId: id
      })
      return { ok: false, error: 'profile_write_failed' }
    }

    if (existing?.id) {
      const { error } = await supabase
        .from('profiles')
        .update({ preferred_name: preferredName.length > 0 ? preferredName : null })
        .eq('id', id)
      if (error) {
        logErrorMessage('[Profile] 更新 preferred_name 失败', {
          detail: toLogError(error),
          userId: id
        })
        return { ok: false, error: 'profile_write_failed' }
      }
    } else {
      const { error } = await supabase.from('profiles').insert({
        id,
        preferred_name: preferredName.length > 0 ? preferredName : null
      })
      if (error) {
        logErrorMessage('[Profile] 插入 preferred_name 失败', {
          detail: toLogError(error),
          userId: id
        })
        return { ok: false, error: 'profile_write_failed' }
      }
    }

    return { ok: true, preferredName }
  } catch (err) {
    logErrorMessage('[Profile] 写 preferred_name 异常', {
      detail: toLogError(err),
      userId: id
    })
    return { ok: false, error: 'profile_write_failed' }
  }
}
