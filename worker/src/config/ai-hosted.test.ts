import { describe, expect, test } from 'bun:test'

import {
  AI_MAX_COMPLETION_TOKENS,
  clampCompletionMaxTokens,
  isDeepSeekAiGatewayEnabled,
  isQuotaExemptUser,
  resolveDeepSeekChatCompletionsUrl,
  resolveHostedLlmViaAiGatewayForLog
} from './ai-hosted'

describe('clampCompletionMaxTokens', () => {
  test('默认硬顶 1024', () => {
    expect(clampCompletionMaxTokens(99999, 256)).toBe(AI_MAX_COMPLETION_TOKENS)
    expect(clampCompletionMaxTokens(64, 256)).toBe(64)
    expect(clampCompletionMaxTokens(undefined, 256)).toBe(256)
  })

  test('可选 hardCap 允许 dreaming 3000 透传', () => {
    expect(clampCompletionMaxTokens(3000, 256, 3000)).toBe(3000)
    expect(clampCompletionMaxTokens(5000, 256, 3000)).toBe(3000)
    expect(clampCompletionMaxTokens(900, 256, 3000)).toBe(900)
  })
})

describe('isQuotaExemptUser', () => {
  test('未设 env → false', () => {
    expect(isQuotaExemptUser({}, 'user-a')).toBe(false)
  })

  test('空字符串 → false', () => {
    expect(isQuotaExemptUser({ AI_HOSTED_QUOTA_EXEMPT_USER_IDS: '' }, 'user-a')).toBe(false)
    expect(isQuotaExemptUser({ AI_HOSTED_QUOTA_EXEMPT_USER_IDS: '   ' }, 'user-a')).toBe(false)
  })

  test('单 id 命中 → true', () => {
    expect(isQuotaExemptUser({ AI_HOSTED_QUOTA_EXEMPT_USER_IDS: 'user-a' }, 'user-a')).toBe(true)
  })

  test('多 id 逗号分隔含空格命中 → true', () => {
    expect(
      isQuotaExemptUser({ AI_HOSTED_QUOTA_EXEMPT_USER_IDS: ' user-a , user-b ,user-c ' }, 'user-b')
    ).toBe(true)
  })

  test('名单外 → false', () => {
    expect(isQuotaExemptUser({ AI_HOSTED_QUOTA_EXEMPT_USER_IDS: 'user-a,user-b' }, 'user-z')).toBe(
      false
    )
  })

  test('子串不算命中', () => {
    expect(isQuotaExemptUser({ AI_HOSTED_QUOTA_EXEMPT_USER_IDS: 'ab' }, 'abc')).toBe(false)
  })
})

describe('resolveHostedLlmViaAiGatewayForLog', () => {
  const gatewayEnv = {
    AI_GATEWAY_ACCOUNT_ID: 'acc123',
    AI_GATEWAY_ID: 'yiveno'
  }

  test('默认 deepinfra → false（即使 Gateway env 已配）', () => {
    expect(resolveHostedLlmViaAiGatewayForLog(gatewayEnv)).toBe(false)
    expect(resolveHostedLlmViaAiGatewayForLog({ ...gatewayEnv, AI_PROVIDER: 'deepinfra' })).toBe(
      false
    )
  })

  test('deepseek 回滚且 Gateway 已配 → true', () => {
    expect(resolveHostedLlmViaAiGatewayForLog({ ...gatewayEnv, AI_PROVIDER: 'deepseek' })).toBe(
      true
    )
  })

  test('deepseek 但未配 Gateway → false', () => {
    expect(resolveHostedLlmViaAiGatewayForLog({ AI_PROVIDER: 'deepseek' })).toBe(false)
  })
})

describe('resolveDeepSeekChatCompletionsUrl', () => {
  test('未配 Gateway → 直连 DeepSeek /v1/chat/completions', () => {
    expect(resolveDeepSeekChatCompletionsUrl({})).toBe(
      'https://api.deepseek.com/v1/chat/completions'
    )
    expect(
      resolveDeepSeekChatCompletionsUrl({
        DEEPSEEK_API_BASE: 'https://api.deepseek.com/'
      })
    ).toBe('https://api.deepseek.com/v1/chat/completions')
    expect(isDeepSeekAiGatewayEnabled({})).toBe(false)
  })

  test('已配 account + gateway → AI Gateway DeepSeek 路径', () => {
    const env = {
      AI_GATEWAY_ACCOUNT_ID: 'acc123',
      AI_GATEWAY_ID: 'yiveno',
      // Gateway 优先，直连 base 被忽略
      DEEPSEEK_API_BASE: 'https://api.deepseek.com'
    }
    expect(isDeepSeekAiGatewayEnabled(env)).toBe(true)
    expect(resolveDeepSeekChatCompletionsUrl(env)).toBe(
      'https://gateway.ai.cloudflare.com/v1/acc123/yiveno/deepseek/chat/completions'
    )
  })

  test('DEEPSEEK_API_BASE 已是 Gateway provider 根时补 chat/completions', () => {
    expect(
      resolveDeepSeekChatCompletionsUrl({
        DEEPSEEK_API_BASE: 'https://gateway.ai.cloudflare.com/v1/acc/gw/deepseek'
      })
    ).toBe('https://gateway.ai.cloudflare.com/v1/acc/gw/deepseek/chat/completions')
  })
})
