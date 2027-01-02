/**
 * 媒体字节云同步（ADR-035 · E1）：refs + 预签名；字节不经 Worker body。
 */

import { Hono } from 'hono'
import { z } from 'zod'

import {
  assertMediaBlobCommitted,
  commitMediaUpload,
  pullMediaRefs,
  reserveMediaUploadSlot,
  upsertMediaRefs
} from '../data-access/sync-media'
import { deviceAuth } from '../middleware/device-auth'
import {
  MediaBlobVariantSchema,
  MediaSha256Schema,
  UserMediaRefAssetSchema
} from '../schemas/sync-media'
import { denyUnlessActivePro } from '../services/memory/require-pro-for-sync'
import { enforceSyncWriteRateLimit } from '../services/sync/sync-write-rate-limit'
import { recordMediaSyncProbe } from '../services/media/media-sync-probe'
import {
  headMediaObject,
  MediaR2ConfigError,
  signMediaGetUrl,
  signMediaPutUrl
} from '../services/media/r2-presign'
import type { Env } from '../types/env'
import { error as logErrorMessage, info } from '../utils/logger'

type MediaVars = {
  Bindings: Env
  Variables: {
    supabaseUserId: string
    supabaseAccessToken: string
    supabaseUserEmail: string | null
  }
}

export const mediaSyncRouter = new Hono<MediaVars>()
mediaSyncRouter.use('*', deviceAuth())

async function requireProForMedia(c: {
  env: Env
  get: (key: 'supabaseUserId') => string
  json: (body: unknown, status?: number) => Response
}): Promise<Response | null> {
  const userId = c.get('supabaseUserId')
  const denied = await denyUnlessActivePro(c.env, userId)
  if (denied) {
    info('[MediaSync] Pro 门禁拒绝', {
      userId,
      error: denied.error,
      status: denied.status,
      ...('reasonCode' in denied ? { reasonCode: denied.reasonCode } : {})
    })
    return c.json(
      {
        error: denied.error,
        ...('reasonCode' in denied ? { reasonCode: denied.reasonCode } : {})
      },
      denied.status
    )
  }
  return null
}

function assertOwnerRefs(userId: string, refs: z.infer<typeof UserMediaRefAssetSchema>[]): boolean {
  for (const ref of refs) {
    if (ref.ownerId !== userId) return false
  }
  return true
}

const RefsPushBodySchema = z.object({
  refs: z.array(UserMediaRefAssetSchema).max(500)
})

const PresignPutBodySchema = z.object({
  sha256: MediaSha256Schema,
  variant: MediaBlobVariantSchema,
  byteSize: z.number().int().positive()
})

const PresignConfirmBodySchema = z.object({
  sha256: MediaSha256Schema,
  variant: MediaBlobVariantSchema
})

const PresignGetBodySchema = z.object({
  sha256: MediaSha256Schema,
  variant: MediaBlobVariantSchema
})

/** POST /api/media/refs/pull */
mediaSyncRouter.post('/refs/pull', async c => {
  const denied = await requireProForMedia(c)
  if (denied) return denied

  const userId = c.get('supabaseUserId')
  let body: unknown = {}
  try {
    body = await c.req.json()
  } catch {
    body = {}
  }
  const parsed = z.object({ since: z.string().datetime().optional() }).safeParse(body ?? {})
  if (!parsed.success) {
    return c.json({ error: 'invalid_payload', issues: parsed.error.issues }, 400)
  }

  try {
    const data = await pullMediaRefs(c.env, userId, undefined, {
      ...(parsed.data.since ? { since: parsed.data.since } : {})
    })
    return c.json({ success: true, data })
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    if (msg === 'media_ref_pull_limit_exceeded') return c.json({ error: msg }, 413)
    if (msg === 'supabase_not_configured') return c.json({ error: msg }, 500)
    logErrorMessage('[MediaSync] refs pull 异常', { detail: msg, userId })
    return c.json({ error: 'media_ref_pull_failed' }, 500)
  }
})

/** POST /api/media/refs/push */
mediaSyncRouter.post('/refs/push', async c => {
  const denied = await requireProForMedia(c)
  if (denied) return denied
  const limited = await enforceSyncWriteRateLimit(c, 'media_refs_push')
  if (limited) return limited

  const userId = c.get('supabaseUserId')
  let body: unknown
  try {
    body = await c.req.json()
  } catch {
    return c.json({ error: 'invalid_json' }, 400)
  }
  const parsed = RefsPushBodySchema.safeParse(body)
  if (!parsed.success) {
    return c.json({ error: 'invalid_payload', issues: parsed.error.issues }, 400)
  }
  if (parsed.data.refs.length === 0) {
    return c.json({ error: 'invalid_payload' }, 400)
  }
  if (!assertOwnerRefs(userId, parsed.data.refs)) {
    return c.json({ error: 'owner_mismatch' }, 403)
  }

  try {
    const written = await upsertMediaRefs(c.env, parsed.data.refs)
    return c.json({ success: true, data: written })
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    logErrorMessage('[MediaSync] refs push 异常', { detail: msg, userId })
    return c.json(
      { error: msg === 'supabase_not_configured' ? msg : 'media_ref_upsert_failed' },
      500
    )
  }
})

/** POST /api/media/presign/put */
mediaSyncRouter.post('/presign/put', async c => {
  const denied = await requireProForMedia(c)
  if (denied) return denied
  const limited = await enforceSyncWriteRateLimit(c, 'media_presign_put')
  if (limited) return limited

  const userId = c.get('supabaseUserId')
  let body: unknown
  try {
    body = await c.req.json()
  } catch {
    return c.json({ error: 'invalid_json' }, 400)
  }
  const parsed = PresignPutBodySchema.safeParse(body)
  if (!parsed.success) {
    return c.json({ error: 'invalid_payload', issues: parsed.error.issues }, 400)
  }

  try {
    await reserveMediaUploadSlot(
      c.env,
      userId,
      parsed.data.sha256,
      parsed.data.variant,
      parsed.data.byteSize
    )
    const signed = await signMediaPutUrl(c.env, {
      ownerId: userId,
      sha256: parsed.data.sha256,
      variant: parsed.data.variant,
      byteSize: parsed.data.byteSize
    })
    recordMediaSyncProbe('presign_put', { variant: parsed.data.variant })
    return c.json({ success: true, data: signed })
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    if (msg === 'media_quota_exceeded') {
      recordMediaSyncProbe('quota_denied')
      return c.json({ error: msg }, 413)
    }
    if (msg === 'media_byte_size_invalid' || msg === 'media_byte_size_mismatch') {
      return c.json({ error: msg }, 400)
    }
    if (err instanceof MediaR2ConfigError) {
      recordMediaSyncProbe('presign_error', { kind: msg })
      return c.json({ error: msg }, 503)
    }
    recordMediaSyncProbe('presign_error')
    logErrorMessage('[MediaSync] presign put 异常', { detail: msg, userId })
    return c.json({ error: 'media_presign_failed' }, 500)
  }
})

/** POST /api/media/presign/confirm */
mediaSyncRouter.post('/presign/confirm', async c => {
  const denied = await requireProForMedia(c)
  if (denied) return denied
  const limited = await enforceSyncWriteRateLimit(c, 'media_presign_confirm')
  if (limited) return limited

  const userId = c.get('supabaseUserId')
  let body: unknown
  try {
    body = await c.req.json()
  } catch {
    return c.json({ error: 'invalid_json' }, 400)
  }
  const parsed = PresignConfirmBodySchema.safeParse(body)
  if (!parsed.success) {
    return c.json({ error: 'invalid_payload', issues: parsed.error.issues }, 400)
  }

  try {
    const head = await headMediaObject(c.env, {
      ownerId: userId,
      sha256: parsed.data.sha256,
      variant: parsed.data.variant
    })
    if (!head.exists || head.size == null) {
      return c.json({ error: 'media_confirm_object_missing' }, 404)
    }
    await commitMediaUpload(c.env, userId, parsed.data.sha256, parsed.data.variant, head.size)
    recordMediaSyncProbe('presign_confirm', { variant: parsed.data.variant })
    return c.json({ success: true, data: { byteSize: head.size } })
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    if (msg === 'media_byte_size_mismatch' || msg === 'media_confirm_not_found') {
      return c.json({ error: msg }, 400)
    }
    if (err instanceof MediaR2ConfigError) {
      return c.json({ error: msg }, 503)
    }
    logErrorMessage('[MediaSync] confirm 异常', { detail: msg, userId })
    return c.json({ error: 'media_confirm_failed' }, 500)
  }
})

/** POST /api/media/presign/get */
mediaSyncRouter.post('/presign/get', async c => {
  const denied = await requireProForMedia(c)
  if (denied) return denied

  const userId = c.get('supabaseUserId')
  let body: unknown
  try {
    body = await c.req.json()
  } catch {
    return c.json({ error: 'invalid_json' }, 400)
  }
  const parsed = PresignGetBodySchema.safeParse(body)
  if (!parsed.success) {
    return c.json({ error: 'invalid_payload', issues: parsed.error.issues }, 400)
  }

  try {
    await assertMediaBlobCommitted(c.env, userId, parsed.data.sha256, parsed.data.variant)
    const signed = await signMediaGetUrl(c.env, {
      ownerId: userId,
      sha256: parsed.data.sha256,
      variant: parsed.data.variant
    })
    recordMediaSyncProbe('presign_get', { variant: parsed.data.variant })
    return c.json({ success: true, data: signed })
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    if (msg === 'media_object_not_found' || msg === 'media_object_not_ready') {
      return c.json({ error: msg }, 404)
    }
    if (err instanceof MediaR2ConfigError) {
      return c.json({ error: msg }, 503)
    }
    logErrorMessage('[MediaSync] presign get 异常', { detail: msg, userId })
    return c.json({ error: 'media_presign_failed' }, 500)
  }
})
