/**
 * preferred_name 归一化与 data-access 读写。
 */

import { describe, expect, spyOn, test } from 'bun:test'

import * as supabaseMod from './supabase'
import {
  getPreferredNameForUser,
  normalizePreferredName,
  PREFERRED_NAME_MAX_LENGTH,
  setPreferredNameForUser
} from './preferred-name'
import type { Env } from '../types/env'

describe('normalizePreferredName', () => {
  test('空 / 纯空白 → 空串；trim；超长截断', () => {
    expect(normalizePreferredName('')).toBe('')
    expect(normalizePreferredName('   ')).toBe('')
    expect(normalizePreferredName('  Ada  ')).toBe('Ada')
    expect(normalizePreferredName('a'.repeat(PREFERRED_NAME_MAX_LENGTH + 5))).toHaveLength(
      PREFERRED_NAME_MAX_LENGTH
    )
  })
})

function createEnv(): Env {
  return {
    SUPABASE_URL: 'https://example.supabase.co',
    SUPABASE_ANON_KEY: 'anon',
    SUPABASE_SERVICE_ROLE_KEY: 'service'
  } as unknown as Env
}

describe('getPreferredNameForUser / setPreferredNameForUser', () => {
  test('读：NULL → 空串', async () => {
    spyOn(supabaseMod, 'hasSupabase').mockReturnValue(true)
    spyOn(supabaseMod, 'createSupabaseClient').mockReturnValue({
      from: () => ({
        select: () => ({
          eq: () => ({
            maybeSingle: async () => ({ data: { preferred_name: null }, error: null })
          })
        })
      })
    } as never)

    const result = await getPreferredNameForUser(createEnv(), 'u1')
    expect(result).toEqual({ ok: true, preferredName: '' })
  })

  test('写：空白清空；往返有值', async () => {
    let stored: string | null = 'Old'
    spyOn(supabaseMod, 'hasSupabase').mockReturnValue(true)
    spyOn(supabaseMod, 'createSupabaseClient').mockReturnValue({
      from: () => ({
        select: () => ({
          eq: () => ({
            maybeSingle: async () => ({ data: { id: 'u1' }, error: null })
          })
        }),
        update: (patch: { preferred_name: string | null }) => ({
          eq: async () => {
            stored = patch.preferred_name
            return { error: null }
          }
        })
      })
    } as never)

    const cleared = await setPreferredNameForUser(createEnv(), 'u1', '   ')
    expect(cleared).toEqual({ ok: true, preferredName: '' })
    expect(stored).toBeNull()

    const set = await setPreferredNameForUser(createEnv(), 'u1', '  Qiwen  ')
    expect(set).toEqual({ ok: true, preferredName: 'Qiwen' })
    expect(stored).toBe('Qiwen')
  })
})
