import { afterEach, describe, expect, test } from 'bun:test'

import { applyWebsitePublicAliasesFromProcessEnv } from './run-dev-keychain-inject.mjs'

describe('applyWebsitePublicAliasesFromProcessEnv', () => {
  const touched = [
    'SUPABASE_URL',
    'SUPABASE_ANON_KEY',
    'WEBSITE_URL',
    'PUBLIC_SUPABASE_URL',
    'PUBLIC_SUPABASE_ANON_KEY',
    'PUBLIC_WEBSITE_URL'
  ]
  /** @type {Record<string, string | undefined>} */
  const snapshot = {}

  afterEach(() => {
    for (const key of touched) {
      if (snapshot[key] === undefined) delete process.env[key]
      else process.env[key] = snapshot[key]
      delete snapshot[key]
    }
  })

  function stash(key) {
    if (!(key in snapshot)) snapshot[key] = process.env[key]
  }

  test('源键有值且 PUBLIC 空 → 写入别名', () => {
    for (const key of touched) stash(key)
    delete process.env.PUBLIC_SUPABASE_URL
    delete process.env.PUBLIC_SUPABASE_ANON_KEY
    delete process.env.PUBLIC_WEBSITE_URL
    process.env.SUPABASE_URL = 'https://example.supabase.co'
    process.env.SUPABASE_ANON_KEY = 'sb_publishable_test'
    process.env.WEBSITE_URL = 'http://localhost:3001'

    applyWebsitePublicAliasesFromProcessEnv()

    expect(process.env.PUBLIC_SUPABASE_URL).toBe('https://example.supabase.co')
    expect(process.env.PUBLIC_SUPABASE_ANON_KEY).toBe('sb_publishable_test')
    expect(process.env.PUBLIC_WEBSITE_URL).toBe('http://localhost:3001')
  })

  test('PUBLIC 已有值 → 不覆盖', () => {
    for (const key of touched) stash(key)
    process.env.SUPABASE_URL = 'https://from-source.example'
    process.env.PUBLIC_SUPABASE_URL = 'https://already-public.example'

    applyWebsitePublicAliasesFromProcessEnv()

    expect(process.env.PUBLIC_SUPABASE_URL).toBe('https://already-public.example')
  })
})
