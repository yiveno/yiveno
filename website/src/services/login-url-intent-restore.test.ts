/**
 * 引导页意图：参数残缺、过期判定配套、replaceState 拼回契约。
 */
import { describe, expect, it } from 'vitest'
import {
  isIncompleteConnectQuery,
  planLoginUrlIntentRestore,
  stripIncompleteConnectQuery
} from './login-url-intent-restore'
import { AUTH_INTENT_TTL_MS, isAuthIntentFresh } from './auth-intent-ttl'

describe('login-url-intent-restore', () => {
  it('replaceState 拼回：session 有 next/intent/connect，URL 缺参', () => {
    const plan = planLoginUrlIntentRestore({
      search: '',
      next: '/pricing',
      intent: 'portal',
      connectExtensionId: 'abcdefghijklmnopqrstuvwxyzabcdef'
    })
    expect(plan.action).toBe('replace')
    if (plan.action === 'replace') {
      expect(plan.search).toContain('next=%2Fpricing')
      expect(plan.search).toContain('intent=portal')
      expect(plan.search).toContain('connect_extension=1')
      expect(plan.search).toContain('extension_id=abcdefghijklmnopqrstuvwxyzabcdef')
    }
  })

  it('不覆盖 error / extension_connected', () => {
    expect(
      planLoginUrlIntentRestore({
        search: '?error=oauth_error',
        next: '/pricing',
        intent: 'subscribe',
        connectExtensionId: 'abcdefghijklmnopqrstuvwxyzabcdef'
      }).action
    ).toBe('noop')
    expect(
      planLoginUrlIntentRestore({
        search: '?extension_connected=1',
        next: '/pricing',
        intent: 'portal',
        connectExtensionId: null
      }).action
    ).toBe('noop')
  })

  it('URL 已有参 → noop', () => {
    expect(
      planLoginUrlIntentRestore({
        search: '?next=/pricing&intent=portal',
        next: '/pricing',
        intent: 'portal',
        connectExtensionId: null
      }).action
    ).toBe('noop')
  })

  it('参数残缺：connect=1 无 id；仅有 id 无旗标', () => {
    expect(isIncompleteConnectQuery('?connect_extension=1')).toBe(true)
    expect(isIncompleteConnectQuery('?extension_id=abcdefghijklmnopqrstuvwxyzabcdef')).toBe(true)
    expect(
      isIncompleteConnectQuery('?connect_extension=1&extension_id=abcdefghijklmnopqrstuvwxyzabcdef')
    ).toBe(false)
  })

  it('stripIncompleteConnectQuery 清掉残缺键、保留其它', () => {
    expect(stripIncompleteConnectQuery('?connect_extension=1&error=oauth_error')).toBe(
      '?error=oauth_error'
    )
  })
})

describe('auth-intent-ttl', () => {
  it('定版 TTL 30 分钟；过期判定', () => {
    expect(AUTH_INTENT_TTL_MS).toBe(30 * 60 * 1000)
    const now = 1_700_000_000_000
    expect(isAuthIntentFresh(now - 1000, now)).toBe(true)
    expect(isAuthIntentFresh(now - AUTH_INTENT_TTL_MS - 1, now)).toBe(false)
    expect(isAuthIntentFresh(NaN, now)).toBe(false)
  })
})
