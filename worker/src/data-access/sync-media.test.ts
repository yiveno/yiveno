/**
 * sync-media：配额预占、墓碑联动、owner 边界（data-access 合约）。
 */

import { afterEach, describe, expect, mock, spyOn, test } from 'bun:test'

import * as supabaseMod from './supabase'
import { MEDIA_CLOUD_QUOTA_BYTES } from '../schemas/sync-media'
import {
  reserveMediaUploadSlot,
  upsertMediaRefs,
  type UserMediaBlobRow,
  type UserMediaRefRow
} from './sync-media'
import type { UserMediaRefAsset } from '../schemas/sync-media'
import type { Env } from '../types/env'

const OWNER = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const ITEM = '11111111-1111-4111-8111-111111111111'
const SHA = 'a'.repeat(64)
const NOW = '2026-12-24T00:00:00.000Z'

const env = {} as Env

type MediaState = {
  refs: UserMediaRefRow[]
  blobs: UserMediaBlobRow[]
}

function createMediaMock(state: MediaState) {
  return {
    from(table: string) {
      let eqOwner: string | null = null
      let eqSha: string | null = null
      let eqVariant: string | null = null
      let eqItem: string | null = null
      let isDeletedNull = false
      let deleting = false
      let upserting = false
      let updating = false
      let ltPending = false
      let inStates: string[] | null = null
      let rowUpdate: Partial<UserMediaBlobRow> | null = null
      let headSelect = false
      let countSelect = false

      const builder = {
        select(_cols: string, opts?: { count?: string; head?: boolean }) {
          if (opts?.count === 'exact') countSelect = true
          if (opts?.head === true) headSelect = true
          return builder
        },
        eq(col: string, val: string) {
          if (col === 'owner_id') eqOwner = val
          if (col === 'sha256') eqSha = val
          if (col === 'variant') eqVariant = val
          if (col === 'memory_item_id') eqItem = val
          return builder
        },
        is(col: string, val: null) {
          if (col === 'deleted_at' && val === null) isDeletedNull = true
          return builder
        },
        in(col: string, vals: string[]) {
          if (col === 'state') inStates = vals
          return builder
        },
        lt(col: string) {
          if (col === 'pending_expires_at') ltPending = true
          return builder
        },
        neq() {
          return builder
        },
        delete() {
          deleting = true
          return builder
        },
        upsert(row: UserMediaBlobRow | UserMediaRefRow) {
          upserting = true
          if (table === 'user_media_blobs') {
            const b = row as UserMediaBlobRow
            const idx = state.blobs.findIndex(
              x => x.owner_id === b.owner_id && x.sha256 === b.sha256 && x.variant === b.variant
            )
            if (idx >= 0) state.blobs[idx] = b
            else state.blobs.push(b)
          }
          if (table === 'user_media_refs') {
            const r = row as UserMediaRefRow
            const idx = state.refs.findIndex(
              x =>
                x.owner_id === r.owner_id &&
                x.memory_item_id === r.memory_item_id &&
                x.sha256 === r.sha256
            )
            if (idx >= 0) state.refs[idx] = r
            else state.refs.push(r)
          }
          return Promise.resolve({ error: null })
        },
        update(patch: Partial<UserMediaBlobRow>) {
          updating = true
          rowUpdate = patch
          return builder
        },
        maybeSingle() {
          if (table === 'user_media_blobs' && eqOwner && eqSha && eqVariant) {
            const found = state.blobs.find(
              b =>
                b.owner_id === eqOwner &&
                b.sha256 === eqSha &&
                b.variant === (eqVariant as 'orig' | 'web')
            )
            return Promise.resolve({ data: found ?? null, error: null })
          }
          if (table === 'user_media_refs' && eqOwner && eqItem && eqSha) {
            const found = state.refs.find(
              r => r.owner_id === eqOwner && r.memory_item_id === eqItem && r.sha256 === eqSha
            )
            return Promise.resolve({
              data: found ? { updated_at: found.updated_at } : null,
              error: null
            })
          }
          return Promise.resolve({ data: null, error: null })
        },
        then(
          resolve: (v: {
            data: unknown
            count: number | null
            error: { message: string } | null
          }) => void
        ) {
          if (deleting && table === 'user_media_blobs' && ltPending) {
            resolve({ data: null, count: null, error: null })
            return
          }
          if (upserting) {
            resolve({ data: null, count: null, error: null })
            return
          }
          if (updating && table === 'user_media_blobs' && eqOwner && eqSha) {
            for (const blob of state.blobs) {
              if (blob.owner_id === eqOwner && blob.sha256 === eqSha) {
                Object.assign(blob, rowUpdate)
              }
            }
            resolve({ data: null, count: null, error: null })
            return
          }
          if (
            table === 'user_media_refs' &&
            eqOwner &&
            eqSha &&
            isDeletedNull &&
            headSelect &&
            countSelect
          ) {
            const count = state.refs.filter(
              r => r.owner_id === eqOwner && r.sha256 === eqSha && r.deleted_at == null
            ).length
            resolve({ data: null, count, error: null })
            return
          }
          if (table === 'user_media_blobs' && eqOwner && inStates != null) {
            let sum = 0
            const now = Date.now()
            for (const b of state.blobs) {
              if (b.owner_id !== eqOwner) continue
              if (!inStates.includes(b.state)) continue
              if (b.state === 'pending_upload' && b.pending_expires_at) {
                if (Date.parse(b.pending_expires_at) < now) continue
              }
              sum += b.byte_size
            }
            resolve({
              data: state.blobs.filter(
                b => b.owner_id === eqOwner && inStates != null && inStates.includes(b.state)
              ),
              count: null,
              error: null
            })
            return
          }
          resolve({ data: null, count: null, error: null })
        }
      }
      return builder
    }
  }
}

function makeRef(overrides: Partial<UserMediaRefAsset> = {}): UserMediaRefAsset {
  return {
    ownerId: OWNER,
    memoryItemId: ITEM,
    sha256: SHA,
    sourceUrl: 'https://example.com/i.png',
    alt: '',
    width: 100,
    height: 80,
    mimeType: 'image/webp',
    byteSize: 1000,
    encodedKind: 'webp',
    isAnimated: false,
    hasAlpha: false,
    originalByteSize: 2000,
    originalMimeType: 'image/png',
    updatedAt: NOW,
    ...overrides
  }
}

afterEach(() => {
  mock.restore()
})

describe('reserveMediaUploadSlot 配额', () => {
  test('超 2GB 拒绝 media_quota_exceeded', async () => {
    const state: MediaState = {
      refs: [],
      blobs: [
        {
          owner_id: OWNER,
          sha256: 'b'.repeat(64),
          variant: 'web',
          state: 'committed',
          byte_size: MEDIA_CLOUD_QUOTA_BYTES - 1000,
          tombstoned_at: null,
          pending_expires_at: null,
          updated_at: NOW
        }
      ]
    }
    spyOn(supabaseMod, 'createSupabaseClient').mockReturnValue(createMediaMock(state) as never)
    await expect(reserveMediaUploadSlot(env, OWNER, SHA, 'web', 2000)).rejects.toThrow(
      'media_quota_exceeded'
    )
  })
})

describe('upsertMediaRefs 墓碑联动', () => {
  test('墓碑 ref 后 blob 标 tombstoned', async () => {
    const state: MediaState = {
      refs: [],
      blobs: [
        {
          owner_id: OWNER,
          sha256: SHA,
          variant: 'web',
          state: 'committed',
          byte_size: 1000,
          tombstoned_at: null,
          pending_expires_at: null,
          updated_at: NOW
        }
      ]
    }
    spyOn(supabaseMod, 'createSupabaseClient').mockReturnValue(createMediaMock(state) as never)
    await upsertMediaRefs(env, [makeRef({ deletedAt: NOW, updatedAt: '2026-12-24T01:00:00.000Z' })])
    expect(state.blobs[0]?.state).toBe('tombstoned')
    expect(state.blobs[0]?.tombstoned_at).not.toBeNull()
  })

  test('新 live ref 清除 blob 墓碑', async () => {
    const state: MediaState = {
      refs: [],
      blobs: [
        {
          owner_id: OWNER,
          sha256: SHA,
          variant: 'web',
          state: 'tombstoned',
          byte_size: 1000,
          tombstoned_at: NOW,
          pending_expires_at: null,
          updated_at: NOW
        }
      ]
    }
    spyOn(supabaseMod, 'createSupabaseClient').mockReturnValue(createMediaMock(state) as never)
    await upsertMediaRefs(env, [makeRef({ updatedAt: '2026-12-24T02:00:00.000Z' })])
    expect(state.blobs[0]?.state).toBe('committed')
    expect(state.blobs[0]?.tombstoned_at).toBeNull()
  })
})
