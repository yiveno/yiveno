/**
 * DODO_PAYMENTS_ENVIRONMENT：允许生产 live_mode 与开发 test_mode 值差，不得进 CRITICAL 等值锁。
 */

import { describe, expect, test } from 'bun:test'

import { CRITICAL_WRANGLER_EQUAL_KEYS, WRANGLER_VAR_DIFF_ALLOWLIST } from './env-manifest.mjs'

describe('DODO_PAYMENTS_ENVIRONMENT wrangler 差分策略', () => {
  test('不在 CRITICAL_WRANGLER_EQUAL_KEYS', () => {
    expect(CRITICAL_WRANGLER_EQUAL_KEYS).not.toContain('DODO_PAYMENTS_ENVIRONMENT')
  })

  test('在 WRANGLER_VAR_DIFF_ALLOWLIST.valueDiffs', () => {
    expect(WRANGLER_VAR_DIFF_ALLOWLIST.valueDiffs).toContain('DODO_PAYMENTS_ENVIRONMENT')
  })

  test('模拟生产 live_mode / 顶层 test_mode：valueDiffs 放行、CRITICAL 不拦', () => {
    const top = { DODO_PAYMENTS_ENVIRONMENT: 'test_mode', AI_PROVIDER: 'deepseek' }
    const prod = { DODO_PAYMENTS_ENVIRONMENT: 'live_mode', AI_PROVIDER: 'deepseek' }
    const valueDiffAllow = new Set(WRANGLER_VAR_DIFF_ALLOWLIST.valueDiffs)
    const failures = []

    for (const key of Object.keys(top).filter(k => k in prod)) {
      if (top[key] === prod[key]) continue
      if (valueDiffAllow.has(key)) continue
      if (CRITICAL_WRANGLER_EQUAL_KEYS.includes(key)) {
        failures.push(`CRITICAL mismatch: ${key}`)
        continue
      }
      failures.push(`unallowlisted mismatch: ${key}`)
    }

    expect(failures).toEqual([])
  })
})
