/**
 * 删除账号（隐私）：清云端 Memory 后注销 Supabase Auth 用户。
 * 订阅/支付行不删，按法律可保留且不再可登录关联。
 */

import { deleteAllDualThreadSketchesForUser } from './dual-thread-sketches'
import { deleteAllCloudMemoryForOwner } from './memory-items'
import { createSupabaseClient, hasSupabase } from './supabase'
import {
  deleteUserMeta,
  markAccountDeletionStarted,
  revokeAllDevicesForUser
} from '../services/auth/device-token-kv'
import type { Env } from '../types/env'
import { error as logErrorMessage, info } from '../utils/logger'

export type DeleteAccountResult = {
  deletedItems: number
  deletedBackups: number
  deletedPreferences: number
  deletedBookmarkNotes: number
  /** ADR-034：云端 note entry 删除计数（随 memory 一并清） */
  deletedNoteEntries: number
  deletedMediaRefs: number
  deletedMediaBlobs: number
  deletedMediaR2Objects: number
  deletedDualThreadSketches: number
}

/**
 * 删除该用户云端 Memory/backups / asset（偏好+附注）/ 暗线草图，并注销 Auth 用户。
 * 各表对 auth.users 为 CASCADE；仍先显式删除以便返回计数（ADR-033 I1）。
 */
export async function deleteAccountForOwner(
  env: Env,
  userId: string
): Promise<DeleteAccountResult> {
  if (!hasSupabase(env)) {
    throw new Error('supabase_not_configured')
  }

  // ① 撤全端 device token → ② 标记删除中 → ③ 清云数据（可重试续跑）
  await revokeAllDevicesForUser(env, userId)
  await markAccountDeletionStarted(env, userId)

  const memory = await deleteAllCloudMemoryForOwner(env, userId)
  const sketches = await deleteAllDualThreadSketchesForUser(env, userId)

  const supabase = createSupabaseClient(env)
  if (!supabase) {
    throw new Error('supabase_not_configured')
  }

  await deleteUserMeta(env, userId)

  const { error } = await supabase.auth.admin.deleteUser(userId)
  if (error) {
    logErrorMessage('[Account] 注销 Auth 用户失败', {
      detail: error.message,
      userId
    })
    throw new Error('account_delete_failed')
  }

  info('[Account] 已删除账号', {
    userId,
    deletedItems: memory.deletedItems,
    deletedBackups: memory.deletedBackups,
    deletedPreferences: memory.deletedPreferences,
    deletedBookmarkNotes: memory.deletedBookmarkNotes,
    deletedDualThreadSketches: sketches.deletedCount
  })
  return {
    ...memory,
    deletedDualThreadSketches: sketches.deletedCount
  }
}
